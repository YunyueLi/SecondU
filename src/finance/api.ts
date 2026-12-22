import { useCallback, useEffect, useRef, useState } from 'react';
import { apiUrl, spaceStorageKey } from '../space';
import type { FinanceState } from './types';

export const financeUrl = (path: string) => apiUrl(`/finance${path}`);

export async function financeRequest<T>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(financeUrl(path), {
    method,
    cache: 'no-store',
    signal,
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error('财务服务返回了无法读取的结果，请重试。');
  }
  if (!response.ok) {
    const payload = result && typeof result === 'object' ? (result as Record<string, unknown>) : {};
    const errorField =
      payload.error && typeof payload.error === 'object'
        ? (payload.error as Record<string, unknown>)
        : undefined;
    const message =
      (typeof errorField?.message === 'string' && errorField.message) ||
      (typeof payload.message === 'string' && payload.message) ||
      (typeof payload.error === 'string' ? payload.error : '操作未完成，请重试。');
    const code = errorField?.code ?? payload.code;
    throw Object.assign(new Error(message), { status: response.status, code });
  }
  return result as T;
}

export function useFinance() {
  const [data, setData] = useState<FinanceState | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const latest = useRef(0),
    alive = useRef(true);
  const controllerRef = useRef<AbortController | null>(null);
  const inFlight = useRef(false);
  const lastStartedAt = useRef(0);
  const refresh = useCallback(async (throwOnError = false) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const request = ++latest.current;
    inFlight.current = true;
    lastStartedAt.current = Date.now();
    if (alive.current) setLoading(true);
    try {
      const state = await financeRequest<FinanceState>(
        '/state',
        undefined,
        'GET',
        controller.signal,
      );
      if (!Array.isArray(state.accounts) || !Array.isArray(state.liabilities))
        throw new Error('账户数据尚未完整返回，请重试。');
      if (alive.current && request === latest.current) {
        setData(state);
        setError('');
      }
      return state;
    } catch (failure) {
      if (controller.signal.aborted) {
        if (throwOnError && alive.current && request === latest.current) throw failure;
        return null;
      }
      if (alive.current && request === latest.current)
        setError(failure instanceof Error ? failure.message : '财务数据读取失败，请重试。');
      if (throwOnError) throw failure;
      return null;
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        inFlight.current = false;
      }
      if (alive.current && request === latest.current) setLoading(false);
    }
  }, []);
  const applyState = useCallback((state: FinanceState) => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    inFlight.current = false;
    ++latest.current;
    if (alive.current) {
      setData(state);
      setError('');
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    void refresh();
    const stream = new EventSource(financeUrl('/events'));
    const changed = () => {
      void refresh();
    };
    const wake = () => {
      if (document.hidden) return;
      if (inFlight.current || Date.now() - lastStartedAt.current < 300) return;
      void refresh();
    };
    stream.addEventListener('state', changed);
    window.addEventListener('finance:changed', changed);
    window.addEventListener('focus', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      alive.current = false;
      ++latest.current;
      controllerRef.current?.abort();
      controllerRef.current = null;
      inFlight.current = false;
      stream.close();
      window.removeEventListener('finance:changed', changed);
      window.removeEventListener('focus', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [refresh]);
  return { data, error, loading, refresh, applyState };
}

export function useHiddenAmounts() {
  const key = spaceStorageKey('finance.hidden');
  const read = () => {
    try {
      return sessionStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  };
  const [hidden, setHidden] = useState(read);
  useEffect(() => {
    const update = () => setHidden(read());
    window.addEventListener('finance:visibility', update);
    return () => window.removeEventListener('finance:visibility', update);
  }, [key]);
  const change = (value: boolean) => {
    setHidden(value);
    try {
      sessionStorage.setItem(key, value ? '1' : '0');
    } catch {
      /* Visibility remains usable for this view. */
    }
    window.dispatchEvent(new Event('finance:visibility'));
  };
  return [hidden, change] as const;
}
