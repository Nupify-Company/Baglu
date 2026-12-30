import type { Metadata } from 'next';

import { privatePage } from '@/components/admin/private-page';
import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';

export const metadata: Metadata = { title: routes.inventory.label };

function InventoryPage() {
  return (
    <PageHeading
      title={routes.inventory.label}
      description="Acompanhe as quantidades e movimentações do estoque."
    />
  );
}

export default privatePage(InventoryPage);
