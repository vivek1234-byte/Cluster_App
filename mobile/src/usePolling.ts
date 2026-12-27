import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { ApiError } from './api';

/** Loads data now, then again every few seconds while the app is open. */
export function usePolling<T>(load: () => Promise<T>, seconds: number, onSignedOut: () => void) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const call = ++latest.current;
    try {
      const result = await load();
      if (call !== latest.current) return;
      setData(result);
      setError(null);
    } catch (e) {
      if (call !== latest.current) return;
      if (e instanceof ApiError && e.status === 401) onSignedOut();
      else setError(e instanceof Error ? e.message : 'Something went wrong');
    }
  }, [load, onSignedOut]);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') refresh();
    }, seconds * 1000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      latest.current++;
      clearInterval(timer);
      subscription.remove();
    };
  }, [refresh, seconds]);

  return { data, error, refresh };
}
