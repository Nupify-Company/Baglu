'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import { isRouteActive, type NavigationItem } from '@/config/navigation';

type ActiveLinkProps = {
  item: NavigationItem;
  className: string;
  children: ReactNode;
};

export function ActiveLink({ item, className, children }: ActiveLinkProps) {
  const pathname = usePathname();

  return (
    <Link
      href={item.href}
      aria-current={isRouteActive(pathname, item) ? 'page' : undefined}
      className={className}
    >
      {children}
    </Link>
  );
}
