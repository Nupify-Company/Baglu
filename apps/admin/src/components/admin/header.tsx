import Image from 'next/image';
import Link from 'next/link';

import { routes } from '@/config/navigation';
import { ActiveLink } from './active-link';
import { Disclosure } from './disclosure';
import { Icon } from './icon';
import styles from './shell.module.css';

export function AdminHeader() {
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
            height={40}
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
          <ActiveLink
            item={routes.profile}
            className="grid size-9 place-items-center rounded-full bg-admin-primary-tint text-[0.8125rem] font-bold text-admin-primary-hover aria-[current=page]:ring-2 aria-[current=page]:ring-admin-primary"
          >
            <span aria-hidden="true">B</span>
            <span className="sr-only">{routes.profile.label}</span>
          </ActiveLink>
        </div>
      </div>
    </header>
  );
}
