import { supabase } from './supabase';

export const API_BASE_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:5000';

export class ApiRequestError extends Error {
  constructor(message, { status = 500, code = 'API_ERROR' } = {}) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Checks Express backend reachability via /api/health.
 */
export async function checkBackendHealth(signal) {
  const response = await fetch(`${API_BASE_URL}/api/health`, { signal });
  if (!response.ok) {
    throw new ApiRequestError(`Health check failed with status ${response.status}`, {
      status: response.status,
      code: 'HEALTH_CHECK_FAILED',
    });
  }
  return response.json();
}

/**
 * Performs an authenticated JSON request to the Express backend using the
 * signed-in user's Supabase JWT access token.
 */
export async function authenticatedApiFetch(
  path,
  { method = 'GET', body, signal } = {}
) {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const token = session?.access_token;
  if (!token) {
    throw new ApiRequestError('Authentication required.', {
      status: 401,
      code: 'UNAUTHORIZED',
    });
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : null;

  if (!response.ok) {
    throw new ApiRequestError(
      payload?.message || `Backend request failed with HTTP ${response.status}.`,
      {
        status: response.status,
        code: payload?.code || 'BACKEND_ERROR',
      }
    );
  }

  return payload;
}
