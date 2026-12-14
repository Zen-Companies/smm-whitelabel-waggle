"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  PHOTO_CATEGORIES,
  WEEKDAYS,
  type HoursPeriod,
  type ListingAttribute,
  type ListingService,
  type SpecialDay,
} from "@/lib/social/google-listing";
import { listingChangeAction, preparePhotoUpload, type ListingState } from "./actions";
import { DAY_LABEL, PHOTO_LABEL, serviceTypeLabel, type ListingPart } from "./edits";

/**
 * One listing edit (design.md §4, confirm in place): the fields, then "Review" shows exactly
 * what changes on Google in plain words, then "Send to Google". Nothing is sent before that.
 */
function ListingEdit({
  accountId,
  part,
  children,
  review = "Review changes",
}: {
  accountId: string;
  part: ListingPart;
  children: React.ReactNode;
  review?: string;
}) {
  const [state, action, pending] = useActionState<ListingState, FormData>(listingChangeAction, {});
  const [editing, setEditing] = useState(true);
  if (state.done) {
    return (
      <div role="status" className="flex flex-col gap-1 text-sm">
        <span className="text-success font-medium">
          Sent to Google. It can take a few minutes to show.
        </span>
        <ul className="text-ink-2 list-disc pl-5">
          {state.done.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
    );
  }
  const reviewing = !editing && !pending && !!state.review;
  return (
    <div className="flex flex-col gap-3">
      <form
        action={action}
        onSubmit={() => setEditing(false)}
        className={reviewing ? "hidden" : "flex flex-col gap-3"}
      >
        <input type="hidden" name="accountId" value={accountId} />
        <input type="hidden" name="part" value={part} />
        <input type="hidden" name="step" value="review" />
        {children}
        <div>
          <Button type="submit" variant="secondary" disabled={pending}>
            {pending ? "Checking…" : review}
          </Button>
        </div>
      </form>
      {reviewing && (
        <form action={action} className="bg-subtle flex flex-col gap-2 rounded-md p-4 text-sm">
          <input type="hidden" name="accountId" value={accountId} />
          <input type="hidden" name="part" value={part} />
          <input type="hidden" name="step" value="send" />
          <input type="hidden" name="change" value={state.change} />
          <input type="hidden" name="review" value={JSON.stringify(state.review)} />
          <b>This changes your Google listing:</b>
          <ul className="list-disc pl-5">
            {state.review!.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="submit" variant="primary">
              Send to Google
            </Button>
            <Button type="button" variant="quiet" onClick={() => setEditing(true)}>
              Go back
            </Button>
          </div>
        </form>
      )}
      {state.error && (
        <p role="alert" className="text-danger text-sm">
          {state.error}
        </p>
      )}
    </div>
  );
}

export function HoursForm({ accountId, hours }: { accountId: string; hours: HoursPeriod[] }) {
  return (
    <ListingEdit accountId={accountId} part="hours">
      <div className="grid gap-2">
        {WEEKDAYS.map((day) => {
          const first = hours.find((h) => h.day === day);
          return (
            <DayRow
              key={day}
              day={day}
              first={first}
              split={hours.filter((h) => h.day === day).length > 1}
            />
          );
        })}
      </div>
    </ListingEdit>
  );
}

function DayRow({
  day,
  first,
  split,
}: {
  day: (typeof WEEKDAYS)[number];
  first?: HoursPeriod;
  split: boolean;
}) {
  const [closed, setClosed] = useState(!first);
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span className="w-24 font-medium">{DAY_LABEL[day]}</span>
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          name={`closed-${day}`}
          checked={closed}
          onChange={(e) => setClosed(e.target.checked)}
        />
        Closed
      </label>
      {!closed && (
        <>
          <input
            type="time"
            className="field w-32"
            name={`open-${day}`}
            defaultValue={first?.open ?? "09:00"}
            aria-label={`${DAY_LABEL[day]} opens`}
          />
          <span>to</span>
          <input
            type="time"
            className="field w-32"
            name={`close-${day}`}
            defaultValue={first?.close === "24:00" ? "00:00" : (first?.close ?? "17:00")}
            aria-label={`${DAY_LABEL[day]} closes`}
          />
          {split && (
            <span className="meta">Google has a second opening this day; saving keeps one.</span>
          )}
        </>
      )}
    </div>
  );
}

export function HolidayForm({ accountId, days }: { accountId: string; days: SpecialDay[] }) {
  const [rows, setRows] = useState(days.length + 1);
  return (
    <ListingEdit accountId={accountId} part="special_hours">
      <div className="grid gap-2">
        {Array.from({ length: rows }, (_, i) => (
          <HolidayRow key={i} i={i} day={days[i]} />
        ))}
      </div>
      <div>
        <Button type="button" variant="quiet" onClick={() => setRows((n) => n + 1)}>
          Add a day
        </Button>
      </div>
    </ListingEdit>
  );
}

function HolidayRow({ i, day }: { i: number; day?: SpecialDay }) {
  const [closed, setClosed] = useState(day ? day.closed : true);
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <input type="hidden" name={`row-${i}`} value="1" />
      <input
        type="date"
        className="field w-44"
        name={`date-${i}`}
        defaultValue={day?.date}
        aria-label="Date"
      />
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          name={`closed-${i}`}
          checked={closed}
          onChange={(e) => setClosed(e.target.checked)}
        />
        Closed
      </label>
      {!closed && (
        <>
          <input
            type="time"
            className="field w-32"
            name={`open-${i}`}
            defaultValue={day?.open ?? "10:00"}
            aria-label="Opens"
          />
          <span>to</span>
          <input
            type="time"
            className="field w-32"
            name={`close-${i}`}
            defaultValue={day?.close ?? "14:00"}
            aria-label="Closes"
          />
        </>
      )}
      {day && (
        <label className="text-ink-2 flex items-center gap-1.5">
          <input type="checkbox" name={`remove-${i}`} /> Remove
        </label>
      )}
    </div>
  );
}

const priceText = (s: ListingService) => (s.price ? String(s.price.amount) : "");

export function ServicesForm({
  accountId,
  services,
}: {
  accountId: string;
  services: ListingService[];
}) {
  const [extra, setExtra] = useState(1);
  return (
    <ListingEdit accountId={accountId} part="services">
      <p className="meta">
        Google replaces the whole list each time, so every service below is sent together.
      </p>
      <div className="grid gap-3">
        {services.map((s, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
            <input type="hidden" name={`row-${i}`} value="1" />
            {s.kind === "structured" ? (
              <>
                <input type="hidden" name={`type-${i}`} value={s.serviceTypeId} />
                <span className="w-64 font-medium">{serviceTypeLabel(s.serviceTypeId)}</span>
              </>
            ) : (
              <>
                <input
                  className="field w-64"
                  name={`name-${i}`}
                  defaultValue={s.name}
                  maxLength={140}
                  aria-label="Service"
                />
                <input
                  className="field w-72"
                  name={`description-${i}`}
                  defaultValue={s.description ?? ""}
                  maxLength={300}
                  placeholder="Description (optional)"
                  aria-label="Description"
                />
              </>
            )}
            <input
              className="field w-28"
              name={`price-${i}`}
              defaultValue={priceText(s)}
              placeholder="Price"
              inputMode="decimal"
              aria-label="Price"
            />
            <label className="text-ink-2 flex items-center gap-1.5">
              <input type="checkbox" name={`remove-${i}`} /> Remove
            </label>
          </div>
        ))}
        {Array.from({ length: extra }, (_, k) => {
          const i = services.length + k;
          return (
            <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
              <input type="hidden" name={`row-${i}`} value="1" />
              <input
                className="field w-64"
                name={`name-${i}`}
                maxLength={140}
                placeholder="New service"
                aria-label="New service"
              />
              <input
                className="field w-72"
                name={`description-${i}`}
                maxLength={300}
                placeholder="Description (optional)"
                aria-label="Description"
              />
              <input
                className="field w-28"
                name={`price-${i}`}
                placeholder="Price"
                inputMode="decimal"
                aria-label="Price"
              />
            </div>
          );
        })}
      </div>
      <div>
        <Button type="button" variant="quiet" onClick={() => setExtra((n) => n + 1)}>
          Add another
        </Button>
      </div>
    </ListingEdit>
  );
}

export function AttributesForm({
  accountId,
  attributes,
}: {
  accountId: string;
  attributes: ListingAttribute[];
}) {
  return (
    <ListingEdit accountId={accountId} part="attributes">
      <div className="grid gap-2 sm:grid-cols-2">
        {attributes.map((a) => (
          <label key={a.id} className="flex items-center justify-between gap-3 text-sm">
            <span>{a.label}</span>
            <select
              className="field w-28"
              name={`attr-${a.id}`}
              defaultValue={a.value === null ? "" : a.value ? "yes" : "no"}
            >
              <option value="">Not set</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </label>
        ))}
      </div>
    </ListingEdit>
  );
}

export function BookForm({ accountId, url }: { accountId: string; url: string | null }) {
  return (
    <ListingEdit accountId={accountId} part="book_link">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Booking page
        <input
          className="field w-full max-w-lg"
          name="url"
          type="url"
          defaultValue={url ?? ""}
          placeholder="https://"
        />
        <span className="meta font-normal">Leave it empty to take the Book button off.</span>
      </label>
    </ListingEdit>
  );
}

export function AddPhotoForm({ accountId }: { accountId: string }) {
  const [url, setUrl] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function pick(file: File | undefined) {
    setProblem(null);
    setUrl("");
    if (!file) return;
    setBusy(true);
    const signed = await preparePhotoUpload({ type: file.type as "image/jpeg", size: file.size });
    if ("error" in signed) {
      setProblem(signed.error);
    } else {
      const put = await fetch(signed.uploadUrl, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      }).catch(() => null);
      if (put?.ok) setUrl(signed.publicUrl);
      else setProblem("The photo couldn't be uploaded. Try again.");
    }
    setBusy(false);
  }
  return (
    <ListingEdit accountId={accountId} part="photo_add">
      <input type="hidden" name="url" value={url} />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <input
          type="file"
          accept="image/jpeg,image/png"
          onChange={(e) => pick(e.target.files?.[0])}
          aria-label="Photo"
        />
        <select
          className="field w-40"
          name="category"
          defaultValue="AT_WORK"
          aria-label="Where it shows"
        >
          {PHOTO_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {PHOTO_LABEL[c]}
            </option>
          ))}
        </select>
        <input
          className="field w-64"
          name="description"
          maxLength={300}
          placeholder="Description (optional)"
          aria-label="Description"
        />
      </div>
      {busy && <p className="meta">Uploading…</p>}
      {problem && (
        <p role="alert" className="text-danger text-sm">
          {problem}
        </p>
      )}
    </ListingEdit>
  );
}

export function RemovePhoto({ accountId, photoId }: { accountId: string; photoId: string }) {
  return (
    <ListingEdit accountId={accountId} part="photo_remove" review="Remove">
      <input type="hidden" name="photoId" value={photoId} />
    </ListingEdit>
  );
}
