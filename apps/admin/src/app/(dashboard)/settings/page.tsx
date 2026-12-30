import type { Metadata } from 'next';

import { privatePage } from '@/components/admin/private-page';
import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';

export const metadata: Metadata = { title: routes.settings.label };

function SettingsPage() {
  return (
    <PageHeading
      title={routes.settings.label}
      description="Gerencie as informações e preferências da loja."
    />
  );
}

export default privatePage(SettingsPage);
