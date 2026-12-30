import { singleFlight } from './single-flight';

const api = process.env.NEXT_PUBLIC_API_PATH;
const lock = 'baglu-session';
let channel: BroadcastChannel | undefined;

export function sessionChannel() {
  if (typeof BroadcastChannel !== 'undefined') {
    channel ??= new BroadcastChannel(lock);
  }
  return channel;
}

function request(path: string, method: 'GET' | 'POST' = 'GET', body?: string) {
  return fetch(`${api}/${path}`, {
    credentials: 'same-origin',
    mode: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body,
  });
}

async function exclusive<T>(operation: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(lock, operation) : operation();
}

// Recheck inside the cross-tab lock. Replaying a rotated cookie revokes the session.
const renewSession = singleFlight(() =>
  exclusive(async () => {
    const me = await request('auth/me');
    // Without Web Locks, require a new login instead of risking a replay.
    if (me.status !== 401 || !navigator.locks) return me;
    const refresh = await request('auth/refresh', 'POST');
    return refresh.status === 200 ? request('auth/me') : refresh;
  }),
);

// Only retry safe reads. Mutations never enter the retry path.
export async function getPrivate(path: string) {
  if (path === 'auth/me') return (await renewSession()).clone();
  const response = await request(path);
  if (response.status !== 401 || path.startsWith('auth/')) return response;
  const session = await renewSession();
  if (session.status !== 200) return session.clone();
  return request(path);
}

export function login(email: string, password: string) {
  return exclusive(async () => {
    const result = await request('auth/login', 'POST', JSON.stringify({ email, password }));
    if (result.status !== 200) return result.status;
    if ((await request('auth/me')).status !== 200) throw new Error('Sessão indisponível.');
    sessionChannel()?.postMessage('changed');
    return 200;
  });
}

export function logout() {
  return exclusive(async () => {
    const result = await request('auth/logout', 'POST');
    if (result.status !== 204) throw new Error('Falha ao sair.');
    sessionChannel()?.postMessage('logout');
  });
}
