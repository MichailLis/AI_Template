import { QueryClientProvider } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

import { useWorkspaceSession } from '../model/session';

import { WorkspaceStaff } from './workspace-staff';

export function WorkspaceSession() {
  const { active, signIn } = useWorkspaceSession();
  const [state, setState] = useState<'ready' | 'pending' | 'denied' | 'offline'>('ready');
  if (active)
    return (
      <QueryClientProvider key={active.id} client={active.client}>
        <WorkspaceStaff api={active.api} />
      </QueryClientProvider>
    );
  return (
    <div className="grid min-h-screen place-items-center bg-admin-bg px-4 py-10">
      <form
        className="grid w-full max-w-sm gap-5 rounded-2xl border border-admin-border bg-admin-panel p-7 shadow-sm"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setState('pending');
          try {
            await signIn(String(form.get('email')).trim(), String(form.get('password')));
            setState('ready');
          } catch (error) {
            setState(
              error && typeof error === 'object' && 'status' in error && error.status === 401
                ? 'denied'
                : 'offline',
            );
          }
        }}
      >
        <div className="grid gap-3">
          <Building2 className="size-10 rounded-xl bg-primary p-2 text-primary-foreground" />
          <h1 className="text-2xl font-semibold tracking-tight">Вход в кабинеты</h1>
          <p className="text-sm text-admin-muted">
            Используйте почту, на которую получили приглашение.
          </p>
        </div>
        <label htmlFor="saas-email" className="grid gap-2 text-sm font-medium">
          Электронная почта
          <Input id="saas-email" name="email" type="email" autoComplete="username" required />
        </label>
        <label htmlFor="saas-password" className="grid gap-2 text-sm font-medium">
          Пароль
          <Input
            id="saas-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {state === 'denied' && <p role="alert">Проверьте почту и пароль.</p>}
        {state === 'offline' && <p role="alert">Не удалось подключиться к сервису кабинетов.</p>}
        <Button disabled={state === 'pending'}>{state === 'pending' ? 'Входим…' : 'Войти'}</Button>
      </form>
    </div>
  );
}
