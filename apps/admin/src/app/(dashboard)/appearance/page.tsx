import type { Metadata } from 'next';

import { privatePage } from '@/components/admin/private-page';
import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';

export const metadata: Metadata = { title: routes.appearance.label };

function AppearancePage() {
  return (
    <PageHeading
      title={routes.appearance.label}
      description="Personalize a apresentação da sua vitrine."
    />
  );
}

export default privatePage(AppearancePage);
