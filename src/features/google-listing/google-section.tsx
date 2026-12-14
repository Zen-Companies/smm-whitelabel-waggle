import * as Sentry from "@sentry/nextjs";
import { can } from "@/features/orgs";
import { getCurrentTenant, RoleGate } from "@/features/tenants";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { googleAccounts, loadListingNow } from "./apply";
import { bookLinkOf, categoryLabel, type ListingNow } from "./edits";
import {
  AddPhotoForm,
  AttributesForm,
  BookForm,
  HolidayForm,
  HoursForm,
  RemovePhoto,
  ServicesForm,
} from "./google-forms";

/**
 * Settings → Google listing (T88, 12 Dec): hours, holiday hours, services, photos, yes/no facts
 * and the Book button of the brand's Google Business Profile. Each edit is reviewed in plain
 * words and sent only when the owner presses "Send to Google" (an audit row each time).
 */
export async function GoogleListingSection() {
  const tenant = await getCurrentTenant();
  const mayEdit = can(tenant.role, "brand.settings");
  const [account] = await googleAccounts(getServiceClient(), tenant.id);
  if (!account) {
    return (
      <section className="flex flex-col gap-2">
        <h2 className="section-title">Google listing</h2>
        <p className="meta">
          Connect your Google Business Profile in Connected accounts to edit it here.
        </p>
      </section>
    );
  }
  let now: ListingNow | null = null;
  try {
    now = await loadListingNow(
      getSocialProvider(),
      account.zernioAccountId,
      AbortSignal.timeout(20_000),
    );
  } catch (error) {
    Sentry.captureException(error, {
      extra: { tenantId: tenant.id, step: "googleListingSection" },
    });
  }
  const id = account.id;
  return (
    <section className="flex flex-col gap-5" aria-labelledby="google-heading">
      <div>
        <h2 id="google-heading" className="section-title">
          Google listing
        </h2>
        <p className="meta">
          What people see on Google Search and Maps
          {now?.listing.name ? ` for ${now.listing.name}` : ""}. Nothing changes on Google until you
          review it and press Send to Google.
        </p>
      </div>
      {!now ? (
        <p className="danger-box">
          Your Google listing couldn&apos;t be loaded right now. Try again in a moment.
        </p>
      ) : !now.listing.verified ? (
        <p className="danger-box">
          Google hasn&apos;t verified this listing yet, so it can&apos;t be changed from Waggle.
          Finish verification in Google, then come back.
        </p>
      ) : (
        <RoleGate allowed={mayEdit} role={tenant.role} what="the Google listing">
          <Part
            title="Hours"
            hint="One opening a day. A closing time before the opening runs past midnight."
          >
            <HoursForm accountId={id} hours={now.listing.hours ?? []} />
          </Part>
          <Part
            title="Holiday hours"
            hint="Days you're closed or open at other times, like Christmas."
          >
            <HolidayForm accountId={id} days={now.listing.specialHours} />
          </Part>
          <Part
            title="Services"
            hint={
              now.listing.category?.label
                ? `Listed under ${now.listing.category.label}. Prices are optional.`
                : "Prices are optional."
            }
          >
            <ServicesForm accountId={id} services={now.listing.services} />
          </Part>
          <Part
            title="Book button"
            hint="Where Google's Book button sends people: your booking or quote page."
          >
            <BookForm accountId={id} url={bookLinkOf(now.links)?.url ?? null} />
          </Part>
          <Part
            title="Photos"
            hint="JPEG or PNG under 5 MB. Google may take a while to show a new photo."
          >
            {now.photos.length > 0 && (
              <ul className="grid gap-3 sm:grid-cols-3">
                {now.photos.slice(0, 30).map((p) => (
                  <li key={p.id} className="flex flex-col gap-1.5">
                    {p.thumbnailUrl && (
                      // Google-hosted thumbnails; next/image would need every Google host allowed.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={p.thumbnailUrl}
                        alt={p.description ?? ""}
                        className="aspect-square w-full rounded-md object-cover"
                      />
                    )}
                    <span className="meta">{p.category ? categoryLabel(p.category) : "Photo"}</span>
                    <RemovePhoto accountId={id} photoId={p.id} />
                  </li>
                ))}
              </ul>
            )}
            <AddPhotoForm accountId={id} />
          </Part>
          {now.attributes.length > 0 && (
            <Part
              title="About your business"
              hint="Yes/no facts Google shows, for your kind of business."
            >
              <AttributesForm accountId={id} attributes={now.attributes} />
            </Part>
          )}
        </RoleGate>
      )}
    </section>
  );
}

function Part({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="card flex flex-col gap-3 p-5">
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="meta">{hint}</p>
      </div>
      {children}
    </div>
  );
}
