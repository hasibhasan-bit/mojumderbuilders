"use client";
import Link from "next/link";
import { useActionState } from "react";
import { customerLoginAction, signupAction } from "./actions";

const q = (next?: string) => (next ? `?next=${encodeURIComponent(next)}` : "");

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(customerLoginAction, null);
  return (
    <form action={action} className="sf-card sf-auth">
      <h1 className="sf-h2">লগইন</h1>
      <p className="sf-sub">আপনার অর্ডার, ডেলিভারি ও ইনভয়েস দেখতে লগইন করুন।</p>
      <input type="hidden" name="next" value={next ?? ""} />
      <label htmlFor="phone">মোবাইল নম্বর</label>
      <input id="phone" name="phone" inputMode="tel" autoComplete="tel" placeholder="০১৭XXXXXXXX" required />
      <label htmlFor="password">পাসওয়ার্ড</label>
      <input id="password" name="password" type="password" autoComplete="current-password" required />
      {state?.error && <div className="alert err" role="alert">{state.error}</div>}
      <button className="sf-btn big" disabled={pending}>{pending ? "অপেক্ষা…" : "লগইন"}</button>
      <p className="sf-sub sf-auth-alt">অ্যাকাউন্ট নেই? <Link href={`/account/signup${q(next)}`}>নতুন অ্যাকাউন্ট খুলুন</Link></p>
      <p className="sf-sub sf-auth-alt">পাসওয়ার্ড ভুলে গেলে হটলাইনে ফোন করুন।</p>
    </form>
  );
}

export function SignupForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(signupAction, null);
  const fe = state?.fields ?? {};
  return (
    <form action={action} className="sf-card sf-auth">
      <h1 className="sf-h2">নতুন অ্যাকাউন্ট</h1>
      <p className="sf-sub">নাম, মোবাইল নম্বর ও একটা পাসওয়ার্ড দিন। অ্যাকাউন্ট থেকে আপনার সব অর্ডারের অবস্থা দেখতে পারবেন।</p>
      <input type="hidden" name="next" value={next ?? ""} />
      <label htmlFor="name">নাম</label>
      <input id="name" name="name" autoComplete="name" required aria-invalid={!!fe.name} />
      {fe.name && <div className="sf-field-err">{fe.name}</div>}
      <label htmlFor="phone">মোবাইল নম্বর</label>
      <input id="phone" name="phone" inputMode="tel" autoComplete="tel" placeholder="০১৭XXXXXXXX" required aria-invalid={!!fe.phone} />
      {fe.phone && <div className="sf-field-err">{fe.phone}</div>}
      <label htmlFor="password">পাসওয়ার্ড (অন্তত ৬ অক্ষর)</label>
      <input id="password" name="password" type="password" autoComplete="new-password" minLength={6} required aria-invalid={!!fe.password} />
      {fe.password && <div className="sf-field-err">{fe.password}</div>}
      {state?.error && !Object.keys(fe).length && <div className="alert err" role="alert">{state.error}</div>}
      <button className="sf-btn big" disabled={pending}>{pending ? "অপেক্ষা…" : "অ্যাকাউন্ট খুলুন"}</button>
      <p className="sf-sub sf-auth-alt">আগেই অ্যাকাউন্ট আছে? <Link href={`/account/login${q(next)}`}>লগইন করুন</Link></p>
    </form>
  );
}
