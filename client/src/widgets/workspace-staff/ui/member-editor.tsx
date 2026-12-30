import { Copy, ShieldCheck, UserMinus } from 'lucide-react';
import { useId, useState } from 'react';

import { adminClassNames as styles } from '@/shared/ui/admin-design-tokens';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/shared/ui/sheet';

import { useMemberEditor } from '../model/actions';

import { AccessFields } from './access-fields';

import type { Confirm, MemberEditorProps } from '../model/actions';
import type { Member } from '../model/types';

const prompts = {
  leave: 'Вы потеряете доступ к кабинету. Для возвращения потребуется новое приглашение.',
  revoke: 'Сотрудник потеряет доступ к кабинету. Все назначения будут сняты.',
  promote: 'Сотрудник получит полный доступ ко всем данным кабинета и управлению сотрудниками.',
};

function InvitationCode({ token, email }: { token: string; email: string }) {
  const [notice, setNotice] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      setNotice('Код скопирован');
    } catch {
      setNotice('Выделите код и скопируйте вручную.');
    }
  }
  return (
    <section className="grid gap-3 text-sm">
      <p className="wrap-anywhere">
        Передайте код получателю {email} по защищённому каналу. После закрытия окна код исчезнет.
      </p>
      <Input
        aria-label="Одноразовый код"
        readOnly
        value={token}
        onFocus={(event) => event.target.select()}
        className="font-mono"
      />
      <Button type="button" variant="outline" onClick={() => void copy()}>
        <Copy />
        Скопировать код
      </Button>
      <span role="status">{notice}</span>
    </section>
  );
}

function editorTitle(member?: Member) {
  if (!member) return 'Приглашение сотрудника';
  return member.role === 'ADMIN' ? 'Права администратора' : 'Права сотрудника';
}

function RoleActions({
  member,
  self,
  setConfirm,
}: {
  member: Member;
  self: boolean;
  setConfirm: (action: Confirm) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2 border-t pt-4">
      {member.role === 'STAFF' && (
        <Button type="button" variant="outline" onClick={() => setConfirm('promote')}>
          <ShieldCheck />
          Назначить администратором
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        className="text-admin-danger-foreground"
        onClick={() => setConfirm(self ? 'leave' : 'revoke')}
      >
        <UserMinus />
        {self ? 'Покинуть кабинет' : 'Отозвать доступ'}
      </Button>
    </div>
  );
}

function submitLabel(member?: Member) {
  if (!member) return 'Создать приглашение';
  return member.role === 'ADMIN' ? 'Сделать сотрудником' : 'Сохранить';
}

export function MemberEditor(props: MemberEditorProps) {
  const { member, onClose, team } = props;
  const emailId = useId();
  const {
    self,
    confirm,
    setConfirm,
    email,
    setEmail,
    access,
    setAccess,
    token,
    reset,
    submit,
    pending,
  } = useMemberEditor(props);
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <SheetContent className={styles.dialog.content} closeDisabled={pending}>
        <SheetHeader>
          <SheetTitle>{editorTitle(member)}</SheetTitle>
          <SheetDescription className="wrap-anywhere">
            {member
              ? [member.name, member.email].filter(Boolean).join(' · ')
              : 'Доступ откроется после принятия приглашения.'}
          </SheetDescription>
        </SheetHeader>
        {token ? (
          <>
            <SheetBody>
              <InvitationCode token={token} email={email} />
            </SheetBody>
            <SheetFooter>
              <Button onClick={onClose}>Готово</Button>
            </SheetFooter>
          </>
        ) : (
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <SheetBody key={confirm ?? 'edit'}>
              {confirm ? (
                <p className={styles.panel.warningInline}>{prompts[confirm]}</p>
              ) : (
                <fieldset disabled={pending} className="grid min-w-0 grid-cols-1 gap-5">
                  {!member && (
                    <label htmlFor={emailId} className="grid gap-1.5 text-sm font-medium">
                      Электронная почта
                      <Input
                        id={emailId}
                        type="email"
                        autoComplete="off"
                        maxLength={254}
                        required
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                      />
                    </label>
                  )}
                  {member?.role === 'ADMIN' && (
                    <p className={styles.panel.warningInline}>
                      Выберите права сотрудника. При смене роли неподтверждённые приглашения этого
                      администратора будут отменены.
                    </p>
                  )}
                  <AccessFields team={team} access={access} onChange={setAccess} />
                  {member && <RoleActions member={member} self={self} setConfirm={setConfirm} />}
                </fieldset>
              )}
            </SheetBody>
            <SheetFooter className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" disabled={pending} onClick={reset}>
                Отмена
              </Button>
              <Button
                type="submit"
                disabled={pending}
                variant={confirm && confirm !== 'promote' ? 'destructive' : 'default'}
              >
                {confirm ? 'Подтвердить' : submitLabel(member)}
              </Button>
            </SheetFooter>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
