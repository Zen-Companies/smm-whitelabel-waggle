import { ShieldCheck } from "lucide-react";

/** Under the catch-up buttons (Febron, 2 Dec): what makes it safe to try. Centered (approved 2 Dec). */
export function TrustBadge() {
  return (
    <p className="border-success/30 bg-success-soft text-success inline-flex items-center gap-2 self-center rounded-full border px-3 py-1.5 text-[13px] font-semibold">
      <ShieldCheck className="size-4 shrink-0" strokeWidth={2} aria-hidden />
      Nothing is sent without your OK
    </p>
  );
}
