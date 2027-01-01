"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api-client";
import {
  fetchOtpOrders,
  fetchSmmOrders,
  type OtpOrder,
  type SmmOrder,
} from "@/lib/orders-client";
import { isOtpInProgress, isSmmInProgress } from "./order-status";

/** Poll cadence while the active tab has non-terminal orders. */
export const ORDERS_POLL_INTERVAL_MS = 5000;

const INITIAL_ERROR_MESSAGE =
  "We couldn't load your orders. Check your connection and try again.";

export type OrdersKind = "otp" | "smm";

export type OrdersFeed<T> = {
  orders: T[];
  /** True once the first load has succeeded (an empty list counts as loaded). */
  loaded: boolean;
  /** True while the initial load or an explicit retry is running. */
  loading: boolean;
  /** Initial-load failure; background poll failures never set this. */
  error: string | null;
  /** A background refresh failed; existing rows stay visible. */
  stale: boolean;
  /** Any order in this feed can still change status. */
  inProgress: boolean;
  retry: () => void;
};

const LOADERS: {
  otp: (signal?: AbortSignal) => Promise<OtpOrder[]>;
  smm: (signal?: AbortSignal) => Promise<SmmOrder[]>;
} = {
  otp: (signal) => fetchOtpOrders(50, { signal }),
  smm: (signal) => fetchSmmOrders(50, { signal }),
};

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

/**
 * Loads one order history tab and keeps it fresh:
 *  - initial load + retryable error state (401 → onUnauthorized),
 *  - while `active` AND any order is non-terminal, polls every 5s,
 *  - pauses when `document.hidden`, resumes on visibilitychange,
 *  - stops once every order is terminal, and cleans up timers/requests on
 *    unmount or when the tab is switched away.
 *
 * Poll failures keep the existing rows (sets `stale` so the UI can say so)
 * instead of blanking the list.
 */
export function useOrdersFeed<T extends { status: string }>({
  kind,
  active,
  onUnauthorized,
}: {
  kind: OrdersKind;
  /** Only the selected tab polls; the other tab keeps its last snapshot. */
  active: boolean;
  onUnauthorized: () => void;
}): OrdersFeed<T> {
  const [orders, setOrders] = useState<T[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const lastAttemptAtRef = useRef(0);
  const onUnauthorizedRef = useRef(onUnauthorized);
  useEffect(() => {
    onUnauthorizedRef.current = onUnauthorized;
  }, [onUnauthorized]);

  const inProgress = orders.some((order) =>
    kind === "otp"
      ? isOtpInProgress(order.status)
      : isSmmInProgress(order.status),
  );

  // Initial load + explicit retries. Initial state already has
  // loading=true/error=null/stale=false, and retry() resets them before
  // bumping retryKey — so this effect only writes state from async callbacks.
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const load = LOADERS[kind] as unknown as (
      signal?: AbortSignal,
    ) => Promise<T[]>;

    load(controller.signal)
      .then((data) => {
        if (cancelled) return;
        lastAttemptAtRef.current = Date.now();
        setOrders(data);
        setLoaded(true);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled || isAbortError(err)) return;
        lastAttemptAtRef.current = Date.now();
        if (err instanceof ApiError && err.status === 401) {
          onUnauthorizedRef.current();
          return;
        }
        setError(INITIAL_ERROR_MESSAGE);
        setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [kind, retryKey]);

  // Poll the active tab while any of its orders is still in progress.
  useEffect(() => {
    if (!loaded || !active || !inProgress) return;
    if (typeof document === "undefined") return;

    const load = LOADERS[kind] as unknown as (
      signal?: AbortSignal,
    ) => Promise<T[]>;
    let cancelled = false;
    let timer: number | undefined;
    let controller: AbortController | null = null;

    const clearTimer = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };

    const schedule = (fixedDelayMs?: number) => {
      clearTimer();
      if (cancelled || document.visibilityState === "hidden") return;
      const wait =
        fixedDelayMs ??
        Math.max(
          0,
          ORDERS_POLL_INTERVAL_MS - (Date.now() - lastAttemptAtRef.current),
        );
      timer = window.setTimeout(() => {
        timer = undefined;
        void poll();
      }, wait);
    };

    const poll = async () => {
      if (cancelled || document.visibilityState === "hidden") return;
      controller?.abort();
      const ctrl = new AbortController();
      controller = ctrl;
      try {
        const data = await load(ctrl.signal);
        if (cancelled || ctrl.signal.aborted) return;
        lastAttemptAtRef.current = Date.now();
        setOrders(data);
        setStale(false);
        schedule(ORDERS_POLL_INTERVAL_MS);
      } catch (err: unknown) {
        if (cancelled || ctrl.signal.aborted || isAbortError(err)) return;
        lastAttemptAtRef.current = Date.now();
        if (err instanceof ApiError && err.status === 401) {
          onUnauthorizedRef.current();
          return;
        }
        // Keep the rows we already have; flag the feed as momentarily stale
        // and try again on the next tick.
        setStale(true);
        schedule(ORDERS_POLL_INTERVAL_MS);
      } finally {
        if (controller === ctrl) controller = null;
      }
    };

    const handleVisibilityChange = () => {
      if (cancelled) return;
      if (document.visibilityState === "hidden") {
        clearTimer();
        controller?.abort();
        controller = null;
        return;
      }
      // Resume: refresh right away if the last response is already stale.
      schedule();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    schedule();

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      clearTimer();
      controller?.abort();
    };
  }, [kind, loaded, active, inProgress]);

  const retry = useCallback(() => {
    setError(null);
    setStale(false);
    setLoading(true);
    setRetryKey((key) => key + 1);
  }, []);

  return { orders, loaded, loading, error, stale, inProgress, retry };
}
