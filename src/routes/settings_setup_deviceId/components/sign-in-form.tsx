import { DatabaseBackupIcon } from "lucide-react";
import { useId, useState } from "react";
import type { FormEvent } from "react";

import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { Switch } from "#/components/primitive/switch/switch";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { m } from "#/paraglide/messages";

/*===== Sign In =====*/
// Step 1: the admin's own account on the switch, which the monitor's own can't be yet. Kept by the page for the steps
// that sign in again (apply, save), never stored.

export type SwitchAccount = { username: string; password: string; clock: boolean };

export function SignInForm({
  ntpServer,
  disabled,
  pending,
  failure,
  onSubmit,
}: {
  ntpServer: string;
  disabled: boolean;
  pending: boolean;
  failure: string | null;
  onSubmit: (account: SwitchAccount) => void;
}) {
  const id = useId();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [clock, setClock] = useState(true);
  const [tried, setTried] = useState(false);
  const missing = { username: username.trim() === "", password: password === "" };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (missing.username || missing.password) return;
    onSubmit({ username: username.trim(), password, clock });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.setup_step_sign_in()}</CardTitle>
        <CardDescription>{m.setup_sign_in_intro()}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate>
          <FieldGroup>
            <FormAlert message={failure ?? undefined} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={(tried && missing.username) || undefined}>
                <FieldLabel htmlFor={`${id}-user`}>{m.setup_sign_in_user()}</FieldLabel>
                <Input
                  id={`${id}-user`}
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  aria-invalid={tried && missing.username}
                  aria-describedby={tried && missing.username ? `${id}-user-error` : undefined}
                />
                <FieldError id={`${id}-user-error`}>
                  {tried && missing.username ? m.setup_sign_in_user_required() : undefined}
                </FieldError>
              </Field>
              <Field data-invalid={(tried && missing.password) || undefined}>
                <FieldLabel htmlFor={`${id}-password`}>{m.setup_sign_in_password()}</FieldLabel>
                {/* Not offered to the browser's password manager: it's a switch account, not this site's. */}
                <Input
                  id={`${id}-password`}
                  type="password"
                  dir="ltr"
                  autoComplete="off"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-invalid={tried && missing.password}
                  aria-describedby={tried && missing.password ? `${id}-password-error` : undefined}
                />
                <FieldError id={`${id}-password-error`}>
                  {tried && missing.password ? m.setup_sign_in_password_required() : undefined}
                </FieldError>
              </Field>
            </div>
            <Field orientation="horizontal">
              <Switch
                id={`${id}-clock`}
                checked={clock}
                onCheckedChange={setClock}
                aria-describedby={`${id}-clock-hint`}
              />
              <FieldContent>
                <FieldLabel htmlFor={`${id}-clock`}>{m.setup_clock()}</FieldLabel>
                <FieldDescription id={`${id}-clock-hint`}>
                  {m.setup_clock_hint({ server: ntpServer || "—" })}
                </FieldDescription>
              </FieldContent>
            </Field>
            <p className="text-body-sm text-muted-foreground">{m.setup_sign_in_privacy()}</p>
            <div>
              <Button type="submit" disabled={disabled}>
                {pending ? <Spinner data-icon="inline-start" /> : <DatabaseBackupIcon data-icon="inline-start" />}
                {pending ? m.setup_reading() : m.setup_read()}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
