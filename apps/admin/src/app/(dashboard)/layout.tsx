import { currentUser } from '@/lib/session';
import { Suspense } from 'react';
import type { Viewport } from 'next';
import type { ReactNode } from 'react';

import { RestoreSession } from '@/components/admin/session';
import { AdminHeader } from '@/components/admin/header';
import { AdminNavigation } from '@/components/admin/navigation';
import styles from '@/components/admin/shell.module.css';

export const viewport: Viewport = { viewportFit: 'cover', themeColor: '#f8fafc' };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<p role="status">Verificando sessão…</p>}>
      <Dashboard>{children}</Dashboard>
    </Suspense>
  );
}

async function Dashboard({ children }: { children: ReactNode }) {
  const user = await currentUser();
  if (!user) return <RestoreSession />;
  return (
    <div className={styles.shell}>
      <a
        className="fixed top-2 left-2 z-20 -translate-y-[150%] rounded-admin-sm bg-admin-surface p-3 focus:translate-y-0"
        href="#content"
      >
        Ir para o conteúdo
      </a>
      <AdminHeader name={user.name} email={user.email} />
      <AdminNavigation />
      <main
        id="content"
        tabIndex={-1}
        className={`${styles.container} pt-[22px] pb-6 md:pt-8 md:pb-12`}
      >
        {children}
      </main>
    </div>
  );
}
