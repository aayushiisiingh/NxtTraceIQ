import { redirect } from 'react-router';

export async function api(path, { method = 'GET', data, signal } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      signal,
      ...(method !== 'GET' && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data ?? {}),
      }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('Could not reach the API. Try again.', { cause: error });
  }

  if (response.status === 204) return null;
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    const error = new Error(payload?.error?.message ?? 'The API could not complete this request.');
    error.status = response.status;
    error.details = payload?.error?.details;
    throw error;
  }
  return payload;
}

export async function load(path, request) {
  try {
    return await api(path, { signal: request.signal });
  } catch (error) {
    if (error.status === 401) throw redirect('/login');
    throw error;
  }
}

export function actionError(error, { protectedRoute = false } = {}) {
  if (protectedRoute && error.status === 401) throw redirect('/login');
  return { message: error.message, details: error.details };
}
