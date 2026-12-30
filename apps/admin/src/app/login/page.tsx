import type { Metadata } from 'next';
import Image from 'next/image';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { Card } from '@/components/ui';
import { loginDestination } from '@/config/navigation';
import { currentUser } from '@/lib/session';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Entrar na conta' };

type Props = { searchParams: Promise<{ next?: string | string[] }> };

export default function LoginPage(props: Props) {
  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <Card className="w-full max-w-[430px] p-[clamp(20px,5vw,32px)]">
        <div className="mb-[18px] flex items-center gap-3 font-bold">
          <Image src="/baglu.png" alt="" width={56} height={56} unoptimized />
          Baglu
        </div>
        <h1 className="text-[clamp(1.65rem,5vw,2.1rem)] leading-tight font-bold tracking-tight">
          Entrar na conta
        </h1>
        <p className="mt-1.5 mb-5 text-sm text-admin-text-secondary">
          Acesse o painel administrativo da Baglu.
        </p>
        <Suspense fallback={<p role="status">Verificando sessão…</p>}>
          <Access {...props} />
        </Suspense>
      </Card>
    </main>
  );
}

async function Access({ searchParams }: Props) {
  const { next } = await searchParams;
  const destination = loginDestination(next);
  if (await currentUser()) redirect(destination);
  return <LoginForm destination={destination} />;
}
