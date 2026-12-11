import { redirect } from "next/navigation";
import { currentCustomer } from "@/lib/customerSession";
import { LoginForm } from "../AuthForms";

export default async function CustomerLogin({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await currentCustomer()) redirect("/account");
  const { next } = await searchParams;
  return <div className="sf-wrap sf-page sf-auth-page"><LoginForm next={next} /></div>;
}
