import { requireCustomer } from "@/lib/customerSession";
import ChangePasswordForm from "./ChangePasswordForm";

export default async function ChangePassword() {
  const me = await requireCustomer();
  return <div className="sf-wrap sf-page sf-auth-page"><ChangePasswordForm isDefault={!!me.passwordIsDefault} /></div>;
}
