import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { DateBn, DateTimeBn } from "@/components/ui";
import {
  grantWebsiteAccessAction, resetWebsitePasswordAction, verifyCustomerAccountAction, websiteAccessEnabledAction,
} from "@/app/erp/actions";

/**
 * Staff control of a customer's website login (customer panel at /account), keyed by mobile number.
 * `account` is the row from accountForPhone(), or null when the number has no login yet.
 */
export default function WebsiteAccessCard({ account, phone, name, canEdit }: {
  account: any | null; phone: string; name: string; canEdit: boolean;
}) {
  const disabled = account?.disabled_at != null;
  const verified = account?.verified_at != null;
  // One card, one tree shape: the "grant" form stays mounted after the account appears, so the
  // one-time password it returns is still on screen after the page refreshes.
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>
        ওয়েবসাইট লগইন{" "}
        {account && (disabled ? <span className="badge err">বন্ধ</span> : <span className="badge ok">চালু</span>)}{" "}
        {account && (verified ? <span className="badge info">যাচাইকৃত</span> : <span className="badge warn">যাচাই হয়নি</span>)}
      </h3>
      {!account ? (
        <p className="muted" style={{ marginTop: 0 }}>এই নম্বরে ({phone}) এখনো কোনো ওয়েবসাইট অ্যাকাউন্ট নেই। অ্যাক্সেস দিলে গ্রাহক মোবাইল নম্বর দিয়ে লগইন করবেন (শুরুর পাসওয়ার্ডও মোবাইল নম্বর) এবং তাঁর অর্ডার, ডেলিভারি, ইনভয়েস ও জমার হিসাব দেখতে পারবেন।</p>
      ) : (
        <>
          <p style={{ marginTop: 0 }}>
            {account.name} ({account.phone}) · খোলা হয়েছে <DateBn v={account.created_at} />
            {account.created_by_name && <> ({account.created_by_name} খুলে দিয়েছেন)</>}
            <br />শেষ লগইন: <DateTimeBn v={account.last_login_at} />
            <br />পাসওয়ার্ড: {account.password_is_default ? <span className="badge warn">এখনো মোবাইল নম্বর (বদলানো হয়নি)</span> : <>গ্রাহক নিজে দিয়েছেন{account.password_changed_at && <> (<DateTimeBn v={account.password_changed_at} />)</>}</>}
            {verified && <><br />যাচাই করেছেন: {account.verified_by_name ?? "—"}, <DateTimeBn v={account.verified_at} /></>}
          </p>
          <p className="muted">
            {disabled
              ? "লগইন বন্ধ: গ্রাহক এখন লগইন করতে পারবেন না।"
              : verified
                ? "গ্রাহক এই নম্বরের সব অর্ডার, ডেলিভারি, ইনভয়েস ও জমার হিসাব দেখতে পান।"
                : "যাচাই হয়নি: গ্রাহক শুধু অ্যাকাউন্ট থেকে দেওয়া অর্ডার দেখতে পান। ফোনে কথা বলে নিশ্চিত হলে যাচাই করুন।"}
          </p>
        </>
      )}
      {canEdit && account && (
        <div className="row" style={{ gap: ".5rem", flexWrap: "wrap", alignItems: "flex-start" }}>
          <ActionForm action={websiteAccessEnabledAction}>
            <input type="hidden" name="account_id" value={account.id} />
            <input type="hidden" name="enabled" value={disabled ? "1" : "0"} />
            <SubmitButton className={`btn small${disabled ? "" : " danger"}`} confirm={disabled ? undefined : "এই গ্রাহকের ওয়েবসাইট লগইন বন্ধ করবেন?"}>
              {disabled ? "লগইন চালু করুন" : "লগইন বন্ধ করুন"}
            </SubmitButton>
          </ActionForm>
          <ActionForm action={verifyCustomerAccountAction}>
            <input type="hidden" name="account_id" value={account.id} />
            <input type="hidden" name="verified" value={verified ? "0" : "1"} />
            <SubmitButton className="btn small secondary">{verified ? "যাচাই বাতিল করুন" : "অ্যাকাউন্ট যাচাই করুন"}</SubmitButton>
          </ActionForm>
          <ActionForm action={resetWebsitePasswordAction}>
            <input type="hidden" name="account_id" value={account.id} />
            <SubmitButton className="btn small secondary" confirm="পাসওয়ার্ড আবার মোবাইল নম্বরে ফিরিয়ে দেবেন? আগের পাসওয়ার্ড আর কাজ করবে না।">পাসওয়ার্ড রিসেট (মোবাইল নম্বর)</SubmitButton>
          </ActionForm>
        </div>
      )}
      {canEdit && (
        <ActionForm action={grantWebsiteAccessAction}>
          {!account && <>
            <input type="hidden" name="phone" value={phone} />
            <input type="hidden" name="name" value={name} />
            <SubmitButton className="btn small">লগইন অ্যাক্সেস দিন</SubmitButton>
          </>}
        </ActionForm>
      )}
    </div>
  );
}
