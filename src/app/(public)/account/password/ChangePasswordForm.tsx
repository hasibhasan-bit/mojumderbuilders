"use client";
import Link from "next/link";
import { useActionState } from "react";
import { changePasswordAction } from "../actions";

export default function ChangePasswordForm({ isDefault }: { isDefault: boolean }) {
  const [state, action, pending] = useActionState(changePasswordAction, null);
  const fe = state?.fields ?? {};
  if (state?.ok) {
    return (
      <div className="sf-card sf-auth">
        <h1 className="sf-h2">পাসওয়ার্ড বদলানো হয়েছে</h1>
        <div className="alert ok" role="status">এখন থেকে নতুন পাসওয়ার্ড দিয়ে লগইন করবেন। অন্য ফোন বা কম্পিউটারে খোলা লগইন বন্ধ হয়ে গেছে।</div>
        <Link href="/account" className="sf-btn big">আমার অ্যাকাউন্টে ফিরুন</Link>
      </div>
    );
  }
  return (
    <form action={action} className="sf-card sf-auth">
      <h1 className="sf-h2">পাসওয়ার্ড বদলান</h1>
      <p className="sf-sub">
        {isDefault
          ? "এখন আপনার পাসওয়ার্ড আপনার মোবাইল নম্বর। নিরাপত্তার জন্য নিজের একটা পাসওয়ার্ড দিন।"
          : "বর্তমান পাসওয়ার্ড দিয়ে নতুন পাসওয়ার্ড ঠিক করুন।"}
      </p>
      <label htmlFor="current">বর্তমান পাসওয়ার্ড{isDefault ? " (আপনার মোবাইল নম্বর)" : ""}</label>
      <input id="current" name="current" type="password" autoComplete="current-password" required aria-invalid={!!fe.current} />
      {fe.current && <div className="sf-field-err">{fe.current}</div>}
      <label htmlFor="next">নতুন পাসওয়ার্ড (অন্তত ৬ অক্ষর)</label>
      <input id="next" name="next" type="password" autoComplete="new-password" minLength={6} required aria-invalid={!!fe.next} />
      {fe.next && <div className="sf-field-err">{fe.next}</div>}
      <label htmlFor="confirm">নতুন পাসওয়ার্ড আবার দিন</label>
      <input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={6} required aria-invalid={!!fe.confirm} />
      {fe.confirm && <div className="sf-field-err">{fe.confirm}</div>}
      {state?.error && !Object.keys(fe).length && <div className="alert err" role="alert">{state.error}</div>}
      <button className="sf-btn big" disabled={pending}>{pending ? "অপেক্ষা…" : "পাসওয়ার্ড বদলান"}</button>
      <p className="sf-sub sf-auth-alt"><Link href="/account">বাতিল, অ্যাকাউন্টে ফিরুন</Link></p>
    </form>
  );
}
