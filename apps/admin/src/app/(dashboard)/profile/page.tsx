import type { Metadata } from 'next';

import { privatePage } from '@/components/admin/private-page';
import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';

export const metadata: Metadata = { title: routes.profile.label };

function ProfilePage() {
  return (
    <PageHeading title={routes.profile.label} description="Gerencie suas informações pessoais." />
  );
}

export default privatePage(ProfilePage);
