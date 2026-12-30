'use client';

import { Button } from '@/components/ui';

export default function ErrorPage() {
  return (
    <main className="m-auto grid gap-4 p-5">
      <p role="alert">Não foi possível carregar o painel.</p>
      <Button onClick={() => window.location.reload()}>Tentar novamente</Button>
    </main>
  );
}
