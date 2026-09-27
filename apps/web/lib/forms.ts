"use client";

import { useState } from "react";
import { ApiError } from "./api";

// useSubmit runs an async action and exposes a form-level error plus
// per-field errors from API validation responses.
export function useSubmit() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function run(fn: () => Promise<void>) {
    setPending(true);
    setError(null);
    setFields({});
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError) {
        if (Object.keys(e.fields).length > 0) setFields(e.fields);
        else setError(e.message);
      } else {
        setError("Something went wrong.");
      }
    } finally {
      setPending(false);
    }
  }

  return { pending, error, fields, run };
}
