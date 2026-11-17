import { zodResolver } from "@hookform/resolvers/zod";
import { EyeIcon, EyeOffIcon, TriangleAlertIcon } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { useForm } from "react-hook-form";

import { Button } from "#/components/primitive/button/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#/components/primitive/input-group/input-group";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { authClient } from "#/lib/auth-client";
import { m } from "#/paraglide/messages";
import { describeAuthError } from "#/routes/auth/auth-errors";
import { signInSchema, type SignInValues } from "#/routes/auth/schema";

/*===== Sign In Form =====*/
export function SignInForm({ onSuccess }: { onSuccess: () => void }) {
  const [formError, setFormError] = useState<string>();
  const form = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: "", password: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const [shown, setShown] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const readCapsLock = (event: KeyboardEvent<HTMLInputElement>) => setCapsLock(event.getModifierState("CapsLock"));

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(undefined);
    const { error } = await authClient.signIn.email(values);
    if (error) return setFormError(describeAuthError(error));
    onSuccess();
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormAlert message={formError} />

        <Field data-invalid={!!errors.email || undefined}>
          <FieldLabel htmlFor="sign-in-email">{m.auth_email_label()}</FieldLabel>
          <Input
            id="sign-in-email"
            type="email"
            dir="ltr"
            autoComplete="email"
            aria-invalid={!!errors.email}
            {...form.register("email")}
          />
          <FieldError errors={[errors.email]} />
        </Field>

        <Field data-invalid={!!errors.password || undefined}>
          <FieldLabel htmlFor="sign-in-password">{m.auth_password_label()}</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id="sign-in-password"
              type={shown ? "text" : "password"}
              dir="ltr"
              autoComplete="current-password"
              aria-invalid={!!errors.password}
              aria-describedby={capsLock ? "sign-in-caps-lock" : undefined}
              onKeyDown={readCapsLock}
              onKeyUp={readCapsLock}
              {...form.register("password", { onBlur: () => setCapsLock(false) })}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label={shown ? m.auth_hide_password() : m.auth_show_password()}
                aria-pressed={shown}
                onClick={() => setShown((value) => !value)}
              >
                {shown ? <EyeOffIcon /> : <EyeIcon />}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          {/* A password typed in capitals fails without saying why: say it while it's being typed. */}
          {capsLock && (
            <p id="sign-in-caps-lock" className="flex items-center gap-1.5 text-caption text-warning">
              <TriangleAlertIcon aria-hidden className="size-3.5 shrink-0" />
              {m.auth_caps_lock()}
            </p>
          )}
          <FieldError errors={[errors.password]} />
        </Field>

        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting && <Spinner data-icon="inline-start" />}
          {m.auth_sign_in_submit()}
        </Button>
      </FieldGroup>
    </form>
  );
}
