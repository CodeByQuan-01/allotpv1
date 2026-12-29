"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchDeposits } from "@/lib/api-client";
import type { Deposit } from "@/lib/api-client";

type DepositsState = {
  deposits: Deposit[];
  mocked: boolean;
  loading: boolean;
  error: string | null;
};

/**
 * Loads deposit history for the wallet page and the history page.
 * 404 falls back to an empty mock list (mocked: true) so the UI can show
 * its "history API coming soon" empty state instead of an error.
 */
export function useDeposits() {
  const [state, setState] = useState<DepositsState>({
    deposits: [],
    mocked: false,
    loading: true,
    error: null,
  });

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const { data, mocked } = await fetchDeposits();
      setState({ deposits: data, mocked, loading: false, error: null });
    } catch {
      setState({
        deposits: [],
        mocked: false,
        loading: false,
        error: "We couldn't load your deposit history. Try again in a moment.",
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { ...state, retry: load };
}