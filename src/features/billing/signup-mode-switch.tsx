import { hasPermission } from "@/features/staff";
import { getServiceClient } from "@/lib/supabase/service";
import { loadSignupMode } from "./signup-mode";
import { SignupModeForm } from "./signup-mode-form";

/** Staff → Switches: the backup switch for the no-Free sign-up (approved 30 Nov). */
export async function SignupModeSwitch() {
  if (!(await hasPermission("flags.manage"))) return null;
  const mode = await loadSignupMode(getServiceClient());
  return (
    <section className="card flex flex-col gap-3 px-5 py-4" aria-labelledby="signup-mode-heading">
      <div className="flex flex-col">
        <h2 id="signup-mode-heading" className="section-title">
          New sign-ups start on
        </h2>
        <p className="meta">
          The backup switch: Free brings back today’s sign-up for new businesses, no deploy.
        </p>
      </div>
      <SignupModeForm initial={mode} />
    </section>
  );
}
