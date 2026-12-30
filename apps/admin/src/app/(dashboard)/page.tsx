import type { Metadata } from 'next';

import { privatePage } from '@/components/admin/private-page';
import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui';

export const metadata: Metadata = { title: routes.overview.label };

function DashboardPage() {
  return (
    <div>
      <PageHeading title={routes.overview.label} description="Acompanhe e gerencie sua loja." />
      <Card>
        <CardHeader>
          <CardTitle>Bem-vindo à Baglu</CardTitle>

          <CardDescription>Seu painel administrativo.</CardDescription>
        </CardHeader>

        <CardContent>A estrutura administrativa está em desenvolvimento.</CardContent>
      </Card>
    </div>
  );
}

export default privatePage(DashboardPage);
