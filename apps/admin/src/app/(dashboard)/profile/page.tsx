import type { Metadata } from 'next';

import { PageHeading } from '@/components/admin/page-heading';
import { routes } from '@/config/navigation';

export const metadata: Metadata = { title: routes.profile.label };

export default function ProfilePage() {
  return (
    <PageHeading title={routes.profile.label} description="Gerencie suas informações pessoais." />
  );
}
