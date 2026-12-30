import type { Viewport } from 'next';
import type { ReactNode } from 'react';

import { AdminHeader } from '@/components/admin/header';
import { AdminNavigation } from '@/components/admin/navigation';
import styles from '@/components/admin/shell.module.css';

export const viewport: Viewport = { viewportFit: 'cover', themeColor: '#f8fafc' };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.shell}>
      <a
        className="fixed top-2 left-2 z-20 -translate-y-[150%] rounded-admin-sm bg-admin-surface p-3 focus:translate-y-0"
        href="#content"
      >
        Ir para o conteúdo
      </a>
      <AdminHeader />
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
