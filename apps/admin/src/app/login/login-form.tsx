'use client';

import { useState, type SubmitEvent } from 'react';
import { Icon } from '@/components/admin/icon';
import { Button, Input } from '@/components/ui';
import { login } from '@/lib/http';
import { loginError, validateLogin } from '@/lib/login';

export function LoginForm({ destination }: { destination: string }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<ReturnType<typeof validateLogin>>();
  const [message, setMessage] = useState('');

  function togglePassword(form: HTMLFormElement | null) {
    const input = form?.elements.namedItem('password');
    if (!(input instanceof HTMLInputElement)) return;
    // Changing the input type can move the caret to the beginning in Chromium.
    const { selectionStart, selectionEnd, selectionDirection } = input;
    setVisible((value) => !value);
    if (document.activeElement === input) {
      window.setTimeout(() => {
        if (document.activeElement === input) {
          input.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? 'none');
        }
      });
    }
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get('email')).trim();
    const password = String(data.get('password'));
    const fields = validateLogin(email, password);
    setErrors(fields);
    setMessage('');
    if (fields.email || fields.password) {
      form.querySelector<HTMLInputElement>(fields.email ? '#email' : '#password')?.focus();
      return;
    }
    setVisible(false);
    setBusy(true);
    try {
      const status = await login(email, password);
      if (status === 200) {
        window.location.replace(destination);
        return;
      }
      setMessage(loginError(status));
    } catch {
      setMessage(loginError(0));
    }
    setBusy(false);
  }

  return (
    <form method="post" noValidate onSubmit={submit} aria-busy={busy} className="grid gap-4">
      <Input
        id="email"
        name="email"
        label="E-mail"
        type="email"
        autoComplete="username"
        autoCapitalize="none"
        required
        disabled={busy}
        error={errors?.email}
      />
      <Input
        id="password"
        name="password"
        label="Senha"
        type={visible ? 'text' : 'password'}
        endAction={
          <Button
            type="button"
            size="compact"
            className="border-transparent"
            aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
            aria-controls="password"
            disabled={busy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => togglePassword(event.currentTarget.form)}
          >
            <Icon name={visible ? 'eyeClosed' : 'eye'} />
          </Button>
        }
        autoComplete="current-password"
        required
        disabled={busy}
        error={errors?.password}
      />
      {message && (
        <p role="alert" className="text-sm text-admin-danger">
          {message}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={busy}>
        {busy ? 'Entrando…' : 'Entrar na conta'}
      </Button>
    </form>
  );
}
