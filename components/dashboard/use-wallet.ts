"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, fetchWallet } from "@/lib/api-client";
import type { Wallet } from "@/lib/api-client";

type WalletState = {
  wallet: Wallet | null;
  mocked: boolean;
  loading: boolean;
  error: string | null;
};

/**
 * Loads the authenticated user's wallet balance for the dashboard and
 * wallet pages. 404 falls back to zero-balance mock data (mocked: true);
 * any other failure surfaces a retryable error message.
 */
export function useWallet() {
  const [state, setState] = useState<WalletState>({
    wallet: null,
    mocked: false,
    loading: true,
    error: null,
  });

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const { data, mocked } = await fetchWallet();
      setState({ wallet: data, mocked, loading: false, error: null });
    } catch (err) {
      setState({
        wallet: null,
        mocked: false,
        loading: false,
        error:
          err instanceof ApiError && err.status === 401
            ? "Your session expired. Please sign in again."
            : "We couldn't load your balance. Check your connection and try again.",
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { ...state, retry: load };
}