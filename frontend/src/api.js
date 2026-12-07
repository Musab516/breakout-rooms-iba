const BASE = import.meta.env.VITE_API_URL || '/api/v1';

export async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    return { ok: false, status: 0, error: { code: 'NETWORK_ERROR', message: 'Could not reach the server. Check your connection and try again.' } };
  }

  const payload = await res.json().catch(() => null);
  if (res.ok && payload?.success) return { ok: true, status: res.status, data: payload.data, pagination: payload.pagination, warnings: payload.warnings };
  const retryAfter = Number(res.headers.get('Retry-After')) || undefined;
  return {
    ok: false,
    status: res.status,
    retryAfter,
    error: payload?.error || { code: 'UNEXPECTED_RESPONSE', message: 'Something went wrong. Please try again.' }
  };
}
