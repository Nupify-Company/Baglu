import type { Metadata } from 'next';

import { privatePage } from '@/components/admin/private-page';
import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';

export const metadata: Metadata = { title: routes.products.label };

function ProductsPage() {
  return (
    <PageHeading
      title={routes.products.label}
      description="Gerencie os produtos do seu catálogo."
    />
  );
}

export default privatePage(ProductsPage);
