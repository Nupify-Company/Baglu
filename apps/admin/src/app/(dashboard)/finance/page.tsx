import type { Metadata } from 'next';

import { privatePage } from '@/components/admin/private-page';
import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';

export const metadata: Metadata = { title: routes.finance.label };

function FinancePage() {
  return (
    <PageHeading
      title={routes.finance.label}
      description="Acompanhe os resultados financeiros da sua loja."
    />
  );
}

export default privatePage(FinancePage);
