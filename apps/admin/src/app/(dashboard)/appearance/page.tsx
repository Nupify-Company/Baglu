import type { Metadata } from 'next';

import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';

export const metadata: Metadata = { title: routes.appearance.label };

export default function AppearancePage() {
  return (
    <PageHeading
      title={routes.appearance.label}
      description="Personalize a apresentação da sua vitrine."
    />
  );
}
