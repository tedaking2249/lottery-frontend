const BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export async function api(path, body) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error('Cannot reach the server. Check your connection and try again.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    const error = new Error(json?.message || 'Something went wrong.');
    error.status = res.status;
    throw error;
  }
  return json;
}