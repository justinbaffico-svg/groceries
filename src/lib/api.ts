// Access sessions can expire while an installed app is still open offline.
// Keep login responses out of application data and let the user sign in again.
export class SignInRequired extends Error {
  constructor() {
    super('Sign in to reconnect. Your changes are saved on this device.');
  }
}

export async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  // Cloudflare Access returns 401 for expired AJAX sessions with this header.
  headers.set('X-Requested-With', 'XMLHttpRequest');
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin', cache: 'no-store', redirect: 'manual' });
  if (res.status === 401 || res.status === 403 || res.type === 'opaqueredirect' || res.redirected) throw new SignInRequired();
  if (!res.ok) throw new Error(`The server answered with an error (${res.status}).`);
  const contentType = res.headers.get('Content-Type') ?? '';
  if (contentType.includes('text/html')) throw new SignInRequired();
  if (!contentType.includes('application/json')) throw new Error('The server returned an unexpected response. Your changes are still waiting.');
  return res.json() as Promise<T>;
}
