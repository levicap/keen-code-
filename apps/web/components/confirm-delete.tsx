"use client";

import { useId, useState, type ReactNode } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { useSubmit } from "@/lib/forms";

// ConfirmDelete guards an irreversible action: the user types the name of
// what they are deleting before the button is enabled.
export function ConfirmDelete({
  title,
  description,
  name,
  action,
  onConfirm,
  disabled,
}: {
  title: string;
  description: ReactNode;
  name: string;
  action: string;
  onConfirm: (confirm: string) => Promise<void>;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const submit = useSubmit();
  const id = useId();

  return (
    <div className="flex flex-col gap-3 rounded-[14px] border border-danger/30 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-xl">
          <h3 className="text-[15px] font-semibold text-danger">{title}</h3>
          <div className="mt-1 text-[13.5px] leading-relaxed text-muted">{description}</div>
        </div>
        {!open && (
          <Button variant="secondary" className="border-danger/40! text-danger!" disabled={disabled} onClick={() => setOpen(true)}>
            {action}
          </Button>
        )}
      </div>
      {open && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit.run(() => onConfirm(typed));
          }}
        >
          {submit.error && <Alert>{submit.error}</Alert>}
          <Field label={`Type “${name}” to confirm`} htmlFor={id} error={submit.fields.confirm}>
            <Input id={id} autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="danger" loading={submit.pending} disabled={typed.trim() !== name}>
              {action}
            </Button>
            <Button type="button" variant="ghost" onClick={() => (setOpen(false), setTyped(""))}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
