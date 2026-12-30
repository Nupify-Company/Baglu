'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui';
import { getPrivate, logout, sessionChannel } from '@/lib/http';

export function RestoreSession() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    async function restore() {
      const url = new URL(window.location.href);
      if (url.searchParams.has('renewed')) {
        setFailed(true);
        return;
      }
      const response = await getPrivate('auth/me');
      if (!active) return;
      if (response.status === 401) {
        window.location.replace('/login?next=' + encodeURIComponent(url.pathname));
      } else if (response.status === 200) {
        // Bound full navigations even when the browser and server disagree.
        url.searchParams.set('renewed', '1');
        window.location.replace(url);
      } else {
        setFailed(true);
      }
    }
    restore().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="grid min-h-dvh place-content-center justify-items-center gap-4 p-5">
      {failed ? (
        <>
          <p role="alert">Não foi possível verificar a sessão.</p>
          <Button onClick={() => window.location.replace(window.location.pathname)}>
            Tentar novamente
          </Button>
        </>
      ) : (
        <p role="status">Verificando sessão…</p>
      )}
    </div>
  );
}

export function Logout() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('renewed')) {
      url.searchParams.delete('renewed');
      window.history.replaceState(null, '', url);
    }
    function reload() {
      window.location.reload();
    }
    function onShow(event: PageTransitionEvent) {
      if (event.persisted) reload();
    }
    window.addEventListener('pageshow', onShow);
    function onChange(event: MessageEvent) {
      if (event.data === 'logout') window.location.replace('/login');
      else reload();
    }
    const channel = sessionChannel();
    channel?.addEventListener('message', onChange);
    return () => {
      channel?.removeEventListener('message', onChange);
      window.removeEventListener('pageshow', onShow);
    };
  }, []);

  async function exit() {
    setBusy(true);
    setFailed(false);
    try {
      await logout();
      window.location.replace('/login');
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <>
      <Button className="mt-3 w-full" disabled={busy} onClick={exit}>
        {busy ? 'Saindo…' : 'Sair da conta'}
      </Button>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-admin-danger">
          Não foi possível sair. Tente novamente.
        </p>
      )}
    </>
  );
}
