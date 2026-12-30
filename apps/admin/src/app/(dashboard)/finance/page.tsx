import type { Metadata } from 'next';

import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';

export const metadata: Metadata = { title: routes.finance.label };

export default function FinancePage() {
  return (
    <PageHeading
      title={routes.finance.label}
      description="Acompanhe os resultados financeiros da sua loja."
    />
  );
}
