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
import { CONFLICT_NOTE_MAX_LENGTH } from "#/orpc/conflict/contract";
import { m } from "#/paraglide/messages";

/*===== Conflict Note Form =====*/
// Marks an IP's conflict as known (`conflict.note`), with a note saying why: a lab's test machines, a failover pair
// sharing an address. The IP then moves under "Known", its alerts stop, and the note stays for its next flip.

type Props = {
  ip: string;
  /** The note the IP has now, to edit; empty when it has none. */
  note: string;
  onDone: () => void;
};

export function ConflictNoteForm({ ip, note, onDone }: Props) {
  const id = useId();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(note);
  const input = useRef<HTMLInputElement>(null);
  // Opened by a tap on "Mark as known": the note is the only thing to type.
  useEffect(() => input.current?.focus(), []);

  const save = useMutation(
    orpc.conflict.note.mutationOptions({
      onSuccess: async (result) => {
        await queryClient.invalidateQueries({ queryKey: orpc.conflict.list.key() });
        toast.add({ title: result.note === null ? m.ipc_note_removed() : m.ipc_note_saved(), type: "success" });
        onDone();
      },
    }),
  );
  const failure = save.error ? describeApiFailure({ error: save.error, fallback: m.ipc_note_failed() }) : null;
  const error = failure?.fields.note;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ ip, note: value });
      }}
    >
      <FieldGroup>
        <FormAlert message={failure?.message ?? undefined} />
        <Field data-invalid={!!error || undefined}>
          <FieldLabel htmlFor={`${id}-note`}>{m.ipc_note_field()}</FieldLabel>
          <Input
            id={`${id}-note`}
            dir="auto"
            autoComplete="off"
            ref={input}
            enterKeyHint="done"
            maxLength={CONFLICT_NOTE_MAX_LENGTH}
            value={value}
            disabled={save.isPending}
            onChange={(event) => setValue(event.target.value)}
            aria-invalid={!!error}
            aria-describedby={[`${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ")}
          />
          <FieldDescription id={`${id}-hint`}>{m.ipc_note_hint()}</FieldDescription>
          <FieldError id={`${id}-error`}>{error}</FieldError>
        </Field>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner data-icon="inline-start" />}
            {m.ipc_note_save()}
          </Button>
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onDone}>
            {m.ipc_note_cancel()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
