import { zodResolver } from "@hookform/resolvers/zod";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "#/components/primitive/button/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#/components/primitive/input-group/input-group";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "#/components/primitive/sheet/sheet";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { authClient } from "#/lib/auth-client";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "#/lib/auth-constants";
import { describeAuthError } from "#/lib/auth-errors";
import { m } from "#/paraglide/messages";

/*===== Schema =====*/
// Written for the form's messages. Better-Auth checks the lengths and the current password again.
const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, { error: () => m.password_form_current_required() }),
    newPassword: z
      .string()
      .min(PASSWORD_MIN_LENGTH, { error: () => m.password_form_too_short({ min: PASSWORD_MIN_LENGTH }) })
      .max(PASSWORD_MAX_LENGTH, { error: () => m.password_form_too_long({ max: PASSWORD_MAX_LENGTH }) }),
    confirmPassword: z.string(),
  })
  .refine((values) => values.confirmPassword === values.newPassword, {
    path: ["confirmPassword"],
    error: () => m.password_form_mismatch(),
  })
  .refine((values) => values.newPassword !== values.currentPassword, {
    path: ["newPassword"],
    error: () => m.password_form_same(),
  });

type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

/*===== Change Password Sheet =====*/
/**
 * The signed-in person changes their own password (Better-Auth `/change-password`), from the account menu. Every other
 * session of the account is signed out; this one gets a fresh session cookie and stays signed in. Only the roles in
 * `PASSWORD_CHANGE_ROLES` see the menu item, and the auth server refuses the rest.
 */
export function ChangePasswordSheet({
  open,
  email,
  onOpenChange,
}: {
  open: boolean;
  /** The account's email, given to password managers so they update the right saved login. */
  email: string;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="end" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{m.password_title()}</SheetTitle>
          <SheetDescription>{m.password_description()}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {/* Mounted only while open: each opening starts with empty fields and no old error. */}
          {open && <ChangePasswordForm email={email} onDone={() => onOpenChange(false)} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/*===== Form =====*/
function ChangePasswordForm({ email, onDone }: { email: string; onDone: () => void }) {
  const id = useId();
  const [formError, setFormError] = useState<string>();
  // One toggle for the three fields: someone checking what they typed wants to compare them.
  const [shown, setShown] = useState(false);
  const form = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ currentPassword, newPassword }) => {
    setFormError(undefined);
    const { error } = await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true });
    if (error) {
      // A wrong current password belongs to its field, where the person will retype it.
      if (error.code === "INVALID_PASSWORD") {
        form.setError("currentPassword", { message: describeAuthError(error) }, { shouldFocus: true });
        return;
      }
      return setFormError(describeAuthError(error));
    }
    toast.add({ title: m.password_saved(), type: "success" });
    onDone();
  });

  const toggle = (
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
  );

  return (
    <form onSubmit={onSubmit} noValidate>
      {/* Password managers pair the new password with this login. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <FieldGroup>
        <FormAlert message={formError} />

        {/*===== Current Password =====*/}
        <Field data-invalid={!!errors.currentPassword || undefined}>
          <FieldLabel htmlFor={`${id}-current`}>{m.password_current_label()}</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id={`${id}-current`}
              type={shown ? "text" : "password"}
              dir="ltr"
              autoComplete="current-password"
              aria-invalid={!!errors.currentPassword}
              {...form.register("currentPassword")}
            />
            {toggle}
          </InputGroup>
          <FieldError errors={[errors.currentPassword]} />
        </Field>

        {/*===== New Password =====*/}
        <Field data-invalid={!!errors.newPassword || undefined}>
          <FieldLabel htmlFor={`${id}-new`}>{m.password_new_label()}</FieldLabel>
          <Input
            id={`${id}-new`}
            type={shown ? "text" : "password"}
            dir="ltr"
            autoComplete="new-password"
            aria-invalid={!!errors.newPassword}
            aria-describedby={`${id}-new-hint`}
            {...form.register("newPassword")}
          />
          <FieldDescription id={`${id}-new-hint`}>{m.password_new_hint({ min: PASSWORD_MIN_LENGTH })}</FieldDescription>
          <FieldError errors={[errors.newPassword]} />
        </Field>

        <Field data-invalid={!!errors.confirmPassword || undefined}>
          <FieldLabel htmlFor={`${id}-confirm`}>{m.password_confirm_label()}</FieldLabel>
          <Input
            id={`${id}-confirm`}
            type={shown ? "text" : "password"}
            dir="ltr"
            autoComplete="new-password"
            aria-invalid={!!errors.confirmPassword}
            {...form.register("confirmPassword")}
          />
          <FieldError errors={[errors.confirmPassword]} />
        </Field>

        {/*===== Actions =====*/}
        <div className="flex gap-2">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting && <Spinner data-icon="inline-start" />}
            {m.password_submit()}
          </Button>
          <Button type="button" variant="outline" onClick={onDone}>
            {m.password_cancel()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
