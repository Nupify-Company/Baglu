import type { Metadata } from 'next';

import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';

export const metadata: Metadata = { title: routes.products.label };

export default function ProductsPage() {
  return (
    <PageHeading
      title={routes.products.label}
      description="Gerencie os produtos do seu catálogo."
    />
  );
}
