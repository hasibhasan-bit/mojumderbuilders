import { redirect } from "next/navigation";
import { currentCustomer } from "@/lib/customerSession";
import { SignupForm } from "../AuthForms";

export default async function CustomerSignup({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await currentCustomer()) redirect("/account");
  const { next } = await searchParams;
  return <div className="sf-wrap sf-page sf-auth-page"><SignupForm next={next} /></div>;
}
