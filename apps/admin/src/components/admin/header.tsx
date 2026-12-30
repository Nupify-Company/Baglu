import Image from 'next/image';
import Link from 'next/link';

import { routes } from '@/config/navigation';
import { Logout } from './session';
import { Disclosure } from './disclosure';
import { Icon } from './icon';
import styles from './shell.module.css';

export function AdminHeader({ name, email }: { name: string; email: string }) {
  return (
    <header className="border-admin-border bg-admin-surface max-md:border-b">
      <div
        className={`${styles.container} flex min-h-16 items-center justify-between gap-3 md:min-h-[74px]`}
      >
        <Link href={routes.overview.href} className="flex min-w-0 items-center gap-3">
          <Image
            src="/baglu.png"
            alt=""
            width={42}
            height={42}
            unoptimized
            className="object-contain"
          />
          <span>
            <strong className="block text-[1.12rem] tracking-[-0.04em]">Baglu</strong>
            <span className="mt-0.5 block text-[0.8125rem] text-admin-text-secondary">
              Painel administrativo
            </span>
          </span>
        </Link>
        <div className="flex items-center gap-3 max-[480px]:gap-1.5">
          <Disclosure
            className={styles.notifications}
            label="Notificações"
            trigger={<Icon name="notifications" />}
          >
            <h2 className="text-xl font-bold">Notificações</h2>
            <p className="mt-2 text-sm text-admin-text-secondary">Nenhuma notificação.</p>
          </Disclosure>
          <Disclosure
            className={`${styles.notifications} ${styles.account}`}
            label={`Conta de ${name}`}
            trigger={<strong>{Array.from(name.trim() || email)[0]?.toUpperCase()}</strong>}
          >
            <p className="font-bold wrap-anywhere">{name}</p>
            <p className="mt-1 text-sm text-admin-text-secondary wrap-anywhere">{email}</p>
            <Link
              href={routes.profile.href}
              className="mt-4 block font-semibold text-admin-primary"
            >
              {routes.profile.label}
            </Link>
            <Logout />
          </Disclosure>
        </div>
      </div>
    </header>
  );
}
