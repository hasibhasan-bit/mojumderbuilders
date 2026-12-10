"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

type State = { ok?: boolean; error?: string; message?: string; fields?: Record<string, string>; at?: number } | null;

export function SubmitButton({ children, className = "btn", confirm }: { children: React.ReactNode; className?: string; confirm?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={className}
      disabled={pending}
      onClick={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}
    >
      {pending ? "অপেক্ষা করুন…" : children}
    </button>
  );
}

/**
 * Form bound to a server action. Shows server-side validation messages and carries a per-render
 * idempotency key so a double-submitted form is recognised by the server.
 */
export function ActionForm({
  action, children, className, resetOnSuccess = false, idempotent = false,
}: {
  action: (prev: State, fd: FormData) => Promise<State>;
  children: React.ReactNode; className?: string; resetOnSuccess?: boolean; idempotent?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const [key, setKey] = useState("");
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (idempotent) setKey(crypto.randomUUID()); }, [idempotent, state?.at]);
  useEffect(() => { if (state?.ok && resetOnSuccess) ref.current?.reset(); }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} className={className}>
      {idempotent && <input type="hidden" name="idempotency_key" value={key} />}
      {children}
      {state?.error && <div className="alert err" role="alert">{state.error}
        {state.fields && <ul>{Object.entries(state.fields).map(([k, v]) => <li key={k}>{v}</li>)}</ul>}</div>}
      {state?.ok && state.message && <div className="alert ok" role="status">{state.message}</div>}
    </form>
  );
}
