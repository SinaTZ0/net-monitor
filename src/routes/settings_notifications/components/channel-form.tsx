import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { z } from "zod";

import { Button } from "#/components/primitive/button/button";
import { FieldError } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Label } from "#/components/primitive/label/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { CHANNEL_FORM_KINDS, channelConfigSchema } from "#/orpc/notification/channel-config";
import type { ChannelConfig, ChannelFormKind } from "#/orpc/notification/channel-config";
import { m } from "#/paraglide/messages";
import { CHANNEL_KIND_LABEL } from "#/routes/settings_notifications/labels";

/*===== Channel Form =====*/
// Adds a channel, or replaces a saved one's settings: the token is never sent back to the browser, so replacing means
// typing it again. Checked here with the API's own schema, so a mistake shows next to its field before any request.

const formSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: () => m.notify_error_name() })
    .max(60),
  config: channelConfigSchema,
});

export type ChannelFormValues = { name: string; config: ChannelConfig };

type Props = {
  /** The form's ids start with this, so two forms on one page don't share them. */
  idPrefix: string;
  initial?: { name: string; kind: ChannelFormKind };
  submitLabel: string;
  /** Resolves to an error message to show, or null when it worked. */
  onSubmit: (values: ChannelFormValues) => Promise<string | null>;
  onCancel?: () => void;
};

export function ChannelForm({ idPrefix, initial, submitLabel, onSubmit, onCancel }: Props) {
  const [kind, setKind] = useState<ChannelFormKind>(initial?.kind ?? "bale");
  const [values, setValues] = useState({ name: initial?.name ?? "", token: "", chatId: "", apiUrl: "", url: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = (field: string) => `${idPrefix}-${field}`;
  const set = (field: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((prev) => ({ ...prev, [field]: event.target.value }));
  const kindItems = CHANNEL_FORM_KINDS.map((value) => ({ value, label: CHANNEL_KIND_LABEL[value]() }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const config =
      kind === "webhook"
        ? { kind, url: values.url }
        : { kind, token: values.token, chatId: values.chatId, apiUrl: values.apiUrl };
    const parsed = formSchema.safeParse({ name: values.name, config });
    if (!parsed.success) {
      // `config.token` → `token`: one error per field, the first that applies.
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path.at(-1) ?? "");
        next[field] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    const message = await onSubmit(parsed.data);
    setBusy(false);
    setFailure(message);
  }

  const field = (name: string, label: string, input: ReactNode, hint?: string) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id(name)}>{label}</Label>
      {input}
      {hint && <p className="text-caption text-muted-foreground">{hint}</p>}
      <FieldError id={id(`${name}-error`)}>{errors[name]}</FieldError>
    </div>
  );
  const invalid = (name: string) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? id(`${name}-error`) : undefined,
  });

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <FormAlert message={failure ?? undefined} />
      <div className="grid gap-4 sm:grid-cols-2">
        {field(
          "kind",
          m.notify_field_kind(),
          <Select items={kindItems} value={kind} onValueChange={(value) => value && setKind(value as ChannelFormKind)}>
            <SelectTrigger id={id("kind")} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {kindItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>,
        )}
        {field(
          "name",
          m.notify_field_name(),
          <Input id={id("name")} value={values.name} onChange={set("name")} {...invalid("name")} />,
        )}
        {kind === "webhook" ? (
          field(
            "url",
            m.notify_field_url(),
            <Input id={id("url")} dir="ltr" type="url" value={values.url} onChange={set("url")} {...invalid("url")} />,
            m.notify_field_url_hint(),
          )
        ) : (
          <>
            {field(
              "token",
              m.notify_field_token(),
              <Input
                id={id("token")}
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                value={values.token}
                onChange={set("token")}
                {...invalid("token")}
              />,
              kind === "bale" ? m.notify_field_token_hint_bale() : m.notify_field_token_hint_telegram(),
            )}
            {field(
              "chatId",
              m.notify_field_chat(),
              <Input
                id={id("chatId")}
                dir="ltr"
                value={values.chatId}
                onChange={set("chatId")}
                {...invalid("chatId")}
              />,
              m.notify_field_chat_hint(),
            )}
            {field(
              "apiUrl",
              m.notify_field_api(),
              <Input
                id={id("apiUrl")}
                dir="ltr"
                type="url"
                placeholder={kind === "bale" ? "https://tapi.bale.ai" : "https://api.telegram.org"}
                value={values.apiUrl}
                onChange={set("apiUrl")}
                {...invalid("apiUrl")}
              />,
              m.notify_field_api_hint(),
            )}
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {m.notify_cancel()}
          </Button>
        )}
      </div>
    </form>
  );
}
