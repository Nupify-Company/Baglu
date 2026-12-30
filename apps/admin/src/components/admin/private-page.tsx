import { Suspense, type ComponentType } from 'react';
import { currentUser } from '@/lib/session';
import { RestoreSession } from './session';

// Keep the check inside each page's render boundary, including sibling navigations
// that reuse the dashboard layout. Never start rendering Content before /me.
export function privatePage(Content: ComponentType) {
  async function AuthorizedContent() {
    if (!(await currentUser())) return <RestoreSession />;
    return <Content />;
  }

  return function PrivatePage() {
    return (
      <Suspense fallback={<p role="status">Verificando sessão…</p>}>
        <AuthorizedContent />
      </Suspense>
    );
  };
}
