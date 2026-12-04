import Link from "next/link";
import { requirePermission } from "@/features/staff";
import { getServiceClient } from "@/lib/supabase/service";
import { ago } from "./derive";

// Talk to us (combined onboarding, part 2, approved 5 Dec): the Business requests owners sent from
// the plan page, newest first, so our team sees them next to the customers. The same request goes
// to HighLevel (business_request) with the answers as a note.

const LOCATIONS: Record<string, string> = {
  "1": "1 location",
  "2-5": "2 to 5 locations",
  "6-20": "6 to 20 locations",
  "20+": "More than 20 locations",
};
const REACH: Record<string, string> = { email: "Email", text: "Text", call: "Call" };

export async function BusinessRequests() {
  await requirePermission("customers.view");
  const db = getServiceClient();
  const { data } = await db
    .from("business_requests")
    .select("id, tenant_id, business_name, locations, reach_by, note, created_at")
    .order("created_at", { ascending: false })
    .limit(10);
  if (!data?.length) return null;
  const now = new Date();
  return (
    <section className="card flex flex-col gap-3 p-5" aria-labelledby="business-requests-title">
      <h2 id="business-requests-title" className="section-title">
        Business requests (Talk to us)
      </h2>
      <ul className="flex flex-col">
        {data.map((r) => (
          <li key={r.id} className="border-line border-b py-2.5 last:border-b-0">
            <Link
              href={`/admin/customers/${r.tenant_id}`}
              className="text-ink flex flex-wrap items-baseline gap-x-3 gap-y-0.5 no-underline"
            >
              <b className="font-semibold">{r.business_name}</b>
              <span className="text-ink-2 text-sm">
                {LOCATIONS[r.locations] ?? r.locations} · {REACH[r.reach_by] ?? r.reach_by}
              </span>
              <span className="text-ink-3 ml-auto text-[13px]">{ago(r.created_at, now)}</span>
              {r.note && <span className="text-ink-2 w-full text-sm">{r.note}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
