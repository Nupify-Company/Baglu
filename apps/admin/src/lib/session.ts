import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { apiOrigin } from './api-origin';

type User = { id: string; name: string; email: string };

// React deduplicates this read only within the current server render.
// Identity never implies membership or a role in any store.
export const currentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get('baglu_at')?.value;
  if (!token) return null;

  const response = await fetch(`${apiOrigin()}${process.env.NEXT_PUBLIC_API_PATH}/auth/me`, {
    headers: { Cookie: `baglu_at=${encodeURIComponent(token)}` },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('Falha ao consultar a sessão.');
  const { user } = await response.json();
  if (
    !user?.id ||
    typeof user.id !== 'string' ||
    typeof user.name !== 'string' ||
    typeof user.email !== 'string'
  ) {
    throw new Error('Resposta de sessão inválida.');
  }
  return { id: user.id, name: user.name, email: user.email };
});
