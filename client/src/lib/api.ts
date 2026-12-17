import { useEffect, useRef, useState } from 'react';
import axios, { AxiosError, type AxiosRequestConfig } from 'axios';

// Keep API requests same-origin so the deployed frontend's /api rewrite
// forwards them to the private backend. This URL is a route, not a secret.
const API_BASE = '/api';

export const apiClient = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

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
  (response) => response,
  async (error) => {
    if (axios.isCancel(error)) {
      return Promise.reject(error);
    }
    const status = error?.response?.status;
    const reqUrl = String(error?.config?.url ?? '');
    if (status === 401 && reqUrl !== '/auth/login') {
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

export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(path));
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const previousPath = useRef(path);

  useEffect(() => {
    if (previousPath.current !== path) {
      previousPath.current = path;
      setData(null);
      setError(null);
    }
    if (!path) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    api<T>(path, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((err) => {
        if (axios.isCancel(err) || err?.name === 'AbortError' || err?.name === 'CanceledError') return;
        if (!controller.signal.aborted) setError(errorDetails(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, version, ...deps]);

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
