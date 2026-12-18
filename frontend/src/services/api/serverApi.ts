// Requests to the Super Major server (backend/). The sign-in is kept in a cookie
// that scripts on the page can't read; every request sends it along.
export const API_BASE = ((import.meta as any).env?.VITE_PUBLISH_API_URL || '/api').replace(/\/+$/, '');

export class ServerError extends Error {
  /** HTTP status; 0 when the server could not be reached at all. */
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ServerError';
    this.status = status;
    this.code = code;
  }
}

/** A request to the server. The extra header proves it comes from this app (see requireAppRequest). */
export const serverFetch = (path: string, init: RequestInit = {}): Promise<Response> =>
  fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'X-Requested-With': 'supermajor', ...(init.headers || {}) },
  });

/** Sends and receives JSON; throws ServerError with a message fit to show. */
export async function serverJson<T>(path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await serverFetch(path, {
      method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ServerError(0, "Can't reach the Super Major server. Check your connection and try again.");
  }
  // A static host answers unknown addresses with a web page instead of JSON, and
  // the dev proxy answers with a plain 500 while the server is down.
  if (!(res.headers.get('content-type') || '').includes('application/json')) {
    throw new ServerError(0, 'The Super Major server is not running at this address.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ServerError(res.status, data.error || `The server answered with an error (${res.status}).`, data.code);
  return data as T;
}
