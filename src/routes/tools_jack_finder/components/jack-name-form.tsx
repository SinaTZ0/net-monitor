import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { orpc } from "#/orpc/client";
import { JACK_LABEL_MAX_LENGTH } from "#/orpc/jack/contract";
import { m } from "#/paraglide/messages";

/*===== Jack Name Form =====*/
// Names the jack just found (`jack.name`), inside the answer panel, while the person is still at the wall plate. The
// scope query carries the names, so it is refetched after a save and the panel shows the new name.

type Props = {
  deviceId: number;
  port: string;
  /** The name the port has now, to edit; empty when it has none. */
  label: string;
  onDone: () => void;
};

export function JackNameForm({ deviceId, port, label, onDone }: Props) {
  const id = useId();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(label);
  const input = useRef<HTMLInputElement>(null);
  // The form opens from a tap on "Name this jack", with the person at the plate: focus (and the phone's keyboard) goes
  // straight to the name.
  useEffect(() => input.current?.focus(), []);

  const save = useMutation(
    orpc.jack.name.mutationOptions({
      onSuccess: async (result) => {
        await queryClient.invalidateQueries({ queryKey: orpc.jack.scope.key() });
        toast.add({
          title: result.label === null ? m.jack_name_removed() : m.jack_name_saved({ label: result.label }),
          type: "success",
        });
        onDone();
      },
    }),
  );
  const failure = save.error ? describeApiFailure({ error: save.error, fallback: m.jack_name_failed() }) : null;
  const error = failure?.fields.label;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ deviceId, port, label: value });
      }}
    >
      <FieldGroup>
        <FormAlert message={failure?.message ?? undefined} />
        <Field data-invalid={!!error || undefined}>
          <FieldLabel htmlFor={`${id}-label`}>{m.jack_name_field()}</FieldLabel>
          <Input
            id={`${id}-label`}
            dir="auto"
            autoComplete="off"
            ref={input}
            enterKeyHint="done"
            maxLength={JACK_LABEL_MAX_LENGTH}
            value={value}
            disabled={save.isPending}
            onChange={(event) => setValue(event.target.value)}
            aria-invalid={!!error}
            aria-describedby={[`${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ")}
          />
          <FieldDescription id={`${id}-hint`}>{m.jack_name_hint()}</FieldDescription>
          <FieldError id={`${id}-error`}>{error}</FieldError>
        </Field>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner data-icon="inline-start" />}
            {m.jack_name_save()}
          </Button>
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onDone}>
            {m.jack_name_cancel()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
