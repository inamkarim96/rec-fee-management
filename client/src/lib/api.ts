import { useEffect, useState } from 'react';
import axios, { AxiosError, type AxiosRequestConfig } from 'axios';

// Keep API requests same-origin so the deployed frontend's /api rewrite
// forwards them to the private backend. This URL is a route, not a secret.
const API_BASE = '/api';

export const apiClient = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

interface ApiCacheEntry {
  data: unknown;
  updatedAt: number;
}

const getCache = new Map<string, ApiCacheEntry>();
const inflightGets = new Map<string, Promise<unknown>>();
let cacheGeneration = 0;

/** Drop cached GET responses and prevent older in-flight reads from repopulating them. */
export function clearApiCache() {
  cacheGeneration += 1;
  getCache.clear();
  inflightGets.clear();
}

function readCached<T>(path: string): T | null {
  const entry = getCache.get(path);
  return entry ? (entry.data as T) : null;
}

function writeCached(path: string, data: unknown, generation: number) {
  if (generation !== cacheGeneration) return;
  // Refresh insertion order so the oldest entries are evicted first.
  getCache.delete(path);
  getCache.set(path, { data, updatedAt: Date.now() });
  if (getCache.size > 250) {
    const oldest = getCache.keys().next().value;
    if (oldest !== undefined) getCache.delete(oldest);
  }
}

function fetchCached<T>(path: string): Promise<T> {
  const existing = inflightGets.get(path);
  if (existing) return existing as Promise<T>;
  const generation = cacheGeneration;
  let tracked: Promise<T>;
  const removeInflight = () => {
    if (inflightGets.get(path) === tracked) inflightGets.delete(path);
  };
  tracked = api<T>(path).then(
    (result) => {
      writeCached(path, result, generation);
      removeInflight();
      return result;
    },
    (err) => {
      removeInflight();
      throw err;
    },
  );
  inflightGets.set(path, tracked);
  return tracked;
}

/** Read a cached GET response synchronously (e.g. for instant palette results). */
export function readApiCache<T>(path: string): T | null {
  return readCached<T>(path);
}

/** Shared cached GET used outside React hooks (auth bootstrap, search palette). */
export function cachedGet<T>(path: string): Promise<T> {
  return fetchCached<T>(path);
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: { path: string; message: string }[];
  retryAfterSeconds?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: { path: string; message: string }[],
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function toApiError(error: unknown): Promise<ApiError> {
  if (error instanceof ApiError) return error;
  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<any>;
    const status = axiosErr.response?.status ?? 0;
    let body: any = axiosErr.response?.data ?? null;
    if (body instanceof Blob) {
      try {
        const text = await body.text();
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    return new ApiError(
      status,
      body?.error?.code ?? (status ? 'REQUEST_FAILED' : 'NETWORK_ERROR'),
      body?.error?.message ??
      (status
        ? `Request failed with status ${status}.`
        : axiosErr.message || 'Network error. Please check your connection.'),
      body?.error?.details,
      typeof body?.error?.retryAfterSeconds === 'number'
        ? body.error.retryAfterSeconds
        : undefined,
    );
  }
  if (error instanceof Error) {
    return new ApiError(0, 'REQUEST_FAILED', error.message);
  }
  return new ApiError(0, 'REQUEST_FAILED', 'Something went wrong. Please try again.');
}

apiClient.interceptors.response.use(
  (response) => {
    const method = String(response.config.method ?? 'get').toUpperCase();
    // Any successful write invalidates cached reads so navigating away and
    // back never shows pre-mutation data.
    if (method !== 'GET' && method !== 'HEAD') clearApiCache();
    return response;
  },
  async (error) => {
    if (axios.isCancel(error)) {
      return Promise.reject(error);
    }
    const status = error?.response?.status;
    const reqUrl = String(error?.config?.url ?? '');
    if (status === 401 && reqUrl !== '/auth/login') {
      clearApiCache();
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    }
    return Promise.reject(await toApiError(error));
  },
);

function normalizeHeaders(headersInit?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headersInit) return out;
  const headers = new Headers(headersInit);
  headers.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = normalizeHeaders(init.headers);
  const method = (init.method || 'GET').toUpperCase();
  if (method === 'GET') {
    headers['Cache-Control'] = 'no-cache, no-store, max-age=0';
    headers.Pragma = 'no-cache';
  }
  let data: unknown = init.body;
  if (typeof init.body === 'string' && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
    headers['Content-Type'] = 'application/json';
  }

  const config: AxiosRequestConfig = {
    url: path,
    method: method as AxiosRequestConfig['method'],
    headers,
    data,
    signal: init.signal ?? undefined,
  };

  const response = await apiClient.request<T>(config);
  if (response.status === 204) return undefined as T;
  return response.data;
}

export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const response = await apiClient.get<Blob>(path, {
    responseType: 'blob',
  });
  const blob = response.data;
  const disposition = String(response.headers['content-disposition'] ?? '');
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function errorDetails(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.details?.length) {
      return `${error.message} (${error.details.map((d) => d.message).join('; ')})`;
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

interface ApiState<T> {
  path: string | null;
  data: T | null;
  loading: boolean;
  error: string | null;
}

/**
 * Stale-while-revalidate data hook. Previously visited pages render their cached
 * response immediately while a fresh request runs in the background. Concurrent
 * identical GETs (including React StrictMode's double effects) share one request,
 * and every successful mutation clears the cache.
 */
export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const cachedForPath = path ? readCached<T>(path) : null;
  const [state, setState] = useState<ApiState<T>>(() => ({
    path,
    data: cachedForPath,
    loading: Boolean(path),
    error: null,
  }));
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!path) {
      setState({ path: null, data: null, loading: false, error: null });
      return;
    }
    const cached = readCached<T>(path);
    setState((previous) => ({
      path,
      data: previous.path === path ? (previous.data ?? cached) : cached,
      loading: true,
      error: null,
    }));
    let cancelled = false;
    fetchCached<T>(path)
      .then((result) => {
        if (!cancelled) {
          setState({ path, data: result, loading: false, error: null });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setState((previous) => ({
            path,
            data: previous.path === path ? previous.data : cached,
            loading: false,
            error: errorDetails(err),
          }));
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, version, ...deps]);

  const active = state.path === path;
  const data = path ? (active ? state.data : cachedForPath) : null;
  const loading = path ? (active ? state.loading : true) : false;
  const error = active ? state.error : null;

  const setData = (value: T | null | ((previous: T | null) => T | null)) => {
    setState((previous) => {
      const prior = previous.path === path ? previous.data : cachedForPath;
      const next =
        typeof value === 'function'
          ? (value as (current: T | null) => T | null)(prior)
          : value;
      if (path && next !== null) writeCached(path, next, cacheGeneration);
      return {
        path,
        data: next,
        loading: previous.loading,
        error: previous.error,
      };
    });
  };

  return {
    data,
    loading,
    error,
    refetch: () => setVersion((v) => v + 1),
    setData,
  };
}

export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
