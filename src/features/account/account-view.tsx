import Link from "next/link";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import {
  DeleteLoginForm,
  DisconnectGoogle,
  EmailRow,
  NameForm,
  PasswordRow,
  SignOutEverywhere,
} from "./account-forms";
import { ThemeChoice } from "@/components/app/theme-choice";
import { formatPhone } from "@/lib/phone";
import { PhoneForm } from "./phone-form";
import { loadUserPhone, type UserPhone } from "./phone-store";

const SOURCE_WORDS: Record<string, string> = {
  signup: "at sign-up",
  after_google: "at sign-up",
  settings: "in Settings",
};

/** "Turned on 2 Dec at sign-up", or null while texting is off. */
function consentLine(p: UserPhone | null): string | null {
  if (!p?.smsConsent || !p.smsConsentAt) return null;
  const day = new Date(p.smsConsentAt).toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
  });
  return `Turned on ${day} ${SOURCE_WORDS[p.smsConsentSource ?? ""] ?? ""}`.trim();
}

const notice: Record<string, string> = {
  changed: "Your email is changed. Sign in with the new one from now on.",
  expired:
    "That confirmation link didn't work. It may be old or already used. Try the change again.",
};

/**
 * Settings → Account (design v3 "Sign-in and account", AuthAccount): this login's name and email,
 * how it signs in (Google, password), sessions, and deleting it. Per login, not per brand.
 */
export async function AccountSection({ emailNotice }: { emailNotice?: string }) {
  const user = await getCurrentUser();
  const db = getServiceClient();
  const [{ data: hasPassword }, { data: blockers }, phone] = await Promise.all([
    db.rpc("login_has_password", { p_user: user.id }),
    db.rpc("login_deletion_blockers", { p_user: user.id }),
    loadUserPhone(db, user.id),
  ]);
  const google = (user.identities ?? []).find((i) => i.provider === "google");
  const googleEmail =
    typeof google?.identity_data?.email === "string" ? google.identity_data.email : user.email;
  const name =
    typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "";
  const email = user.email ?? "";

  return (
    <div className="flex max-w-[720px] flex-col gap-5">
      <h2 className="section-title">Account</h2>
      {emailNotice && notice[emailNotice] && (
        <p role="status" className={emailNotice === "changed" ? "banner" : "danger-box"}>
          {notice[emailNotice]}
        </p>
      )}

      <section className="card flex flex-col gap-4 p-5">
        <h3 className="text-base font-semibold">Profile</h3>
        <NameForm name={name} />
        <EmailRow email={email} />
        {/* Mobile number and texting (approved 2 Dec). */}
        <PhoneForm
          phone={phone ? formatPhone(phone.phone).replace(/^\+1 /, "") : ""}
          country={phone?.country ?? null}
          smsConsent={phone?.smsConsent ?? false}
          consentLine={consentLine(phone)}
        />
      </section>

      <section className="card flex flex-col gap-3 p-5" aria-labelledby="appearance-title">
        <h3 id="appearance-title" className="text-base font-semibold">
          Appearance
        </h3>
        <p className="text-ink-2 text-sm">
          Light, dark, or whatever your device uses. Saved on this device.
        </p>
        <ThemeChoice className="self-start" />
      </section>

      <section className="card flex flex-col gap-4 p-5">
        <h3 className="text-base font-semibold">How you sign in</h3>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex flex-col">
            <b className="font-semibold">Google</b>
            <span className="text-ink-2 text-sm">
              {google
                ? `Connected · ${googleEmail}`
                : `Not connected. Sign in once with Google as ${email} to connect it.`}
            </span>
          </span>
          {google && hasPassword && <DisconnectGoogle />}
        </div>
        <PasswordRow hasPassword={hasPassword === true} />
        {google && !hasPassword && (
          <span className="meta">
            Disconnect Google is offered once a password is set, so you can always sign in.
          </span>
        )}
      </section>

      <section className="card flex flex-col gap-3 p-5">
        <h3 className="text-base font-semibold">Sessions</h3>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-ink-2">Sign out on every phone and computer at once.</span>
          <SignOutEverywhere />
        </div>
      </section>

      <section className="card flex flex-col gap-3 border-red-200 p-5">
        <h3 className="text-base font-semibold">Delete login</h3>
        <p className="text-ink-2">
          Removes you from every organization. Brands and their data stay with their organizations;
          brands in your own organization can be restored for 3 months.
        </p>
        {blockers && blockers.length > 0 ? (
          <div className="border-honey bg-honey-tint/60 rounded-lg border p-3 text-sm">
            You&apos;re the only Owner of{" "}
            <b className="font-semibold">{blockers.map((b) => b.organization_name).join(", ")}</b>.
            Make another member Owner on its{" "}
            <Link href="/settings/team" className="font-medium">
              Team page
            </Link>{" "}
            first, or close it.
          </div>
        ) : (
          <DeleteLoginForm email={email} />
        )}
      </section>
    </div>
  );
}
