"use client";
import { useActionState } from "react";
import { loginAction } from "./actions";

export default function Login() {
  const [state, action, pending] = useActionState(loginAction, null);
  return (
    <div style={{ maxWidth: 380, margin: "10vh auto", padding: "1rem" }}>
      <form action={action} className="card">
        <h1>মজুমদার বিল্ডার্স ERP</h1>
        <p className="muted">কর্মীদের লগইন</p>
        <label htmlFor="u">ইউজারনেম</label>
        <input id="u" name="username" autoComplete="username" required autoCapitalize="none" />
        <label htmlFor="p" style={{ marginTop: ".6rem" }}>পাসওয়ার্ড</label>
        <input id="p" name="password" type="password" autoComplete="current-password" required />
        {state?.error && <div className="alert err">{state.error}</div>}
        <button className="btn" style={{ width: "100%", marginTop: ".9rem" }} disabled={pending}>{pending ? "অপেক্ষা…" : "লগইন"}</button>
      </form>
    </div>
  );
}
