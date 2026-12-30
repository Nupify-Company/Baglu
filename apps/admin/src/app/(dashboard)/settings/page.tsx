import type { Metadata } from 'next';

import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';

export const metadata: Metadata = { title: routes.settings.label };

export default function SettingsPage() {
  return (
    <PageHeading
      title={routes.settings.label}
      description="Gerencie as informações e preferências da loja."
    />
  );
}
