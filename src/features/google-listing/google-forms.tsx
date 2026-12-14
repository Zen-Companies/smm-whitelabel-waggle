"use client";

import { useActionState, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { MenuSelect } from "@/components/ui/menu-select";
import { Switch } from "@/components/app/switch";
import { cn } from "cn";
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
    <div className="flex min-h-11 flex-wrap items-center gap-3 text-sm">
      <span className="w-24 font-medium">{DAY_LABEL[day]}</span>
      <OpenSwitch
        name={`closed-${day}`}
        closed={closed}
        onToggle={() => setClosed((c) => !c)}
        label={`Open on ${DAY_LABEL[day]}`}
      />
      {closed ? (
        <span className="text-ink-3">Closed</span>
      ) : (
        <>
          <TimeField
            name={`open-${day}`}
            initial={first?.open ?? "09:00"}
            label={`${DAY_LABEL[day]} opens at`}
          />
          <span aria-hidden className="text-ink-3">
            –
          </span>
          <TimeField
            name={`close-${day}`}
            initial={first?.close === "24:00" ? "00:00" : (first?.close ?? "17:00")}
            label={`${DAY_LABEL[day]} closes at`}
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
  const [removed, setRemoved] = useState(false);
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-3 text-sm">
      <input type="hidden" name={`row-${i}`} value="1" />
      <div className={cn("flex flex-wrap items-center gap-3", removed && "opacity-40")}>
        <input
          type="date"
          className="field w-44"
          name={`date-${i}`}
          defaultValue={day?.date}
          aria-label="Date"
          disabled={removed}
        />
        <OpenSwitch
          name={`closed-${i}`}
          closed={closed}
          onToggle={() => setClosed((c) => !c)}
          label="Open that day"
          disabled={removed}
        />
        {closed ? (
          <span className="text-ink-3">Closed</span>
        ) : (
          <>
            <TimeField name={`open-${i}`} initial={day?.open ?? "10:00"} label="Opens at" />
            <span aria-hidden className="text-ink-3">
              –
            </span>
            <TimeField name={`close-${i}`} initial={day?.close ?? "14:00"} label="Closes at" />
          </>
        )}
      </div>
      {day && <RemoveToggle name={`remove-${i}`} removed={removed} onToggle={setRemoved} />}
    </div>
  );
}

const priceText = (s: ListingService) => (s.price ? String(s.price.amount) : "");

function ServiceRow({ i, service: s }: { i: number; service: ListingService }) {
  const [removed, setRemoved] = useState(false);
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-2 text-sm">
      <input type="hidden" name={`row-${i}`} value="1" />
      <div className={cn("flex flex-wrap items-center gap-2", removed && "opacity-40")}>
        {s.kind === "structured" ? (
          <>
            <input type="hidden" name={`type-${i}`} value={s.serviceTypeId} />
            <span className={cn("w-64 font-medium", removed && "line-through")}>
              {serviceTypeLabel(s.serviceTypeId)}
            </span>
          </>
        ) : (
          <>
            <input
              className="field w-64"
              name={`name-${i}`}
              defaultValue={s.name}
              maxLength={140}
              aria-label="Service"
              readOnly={removed}
            />
            <input
              className="field w-72"
              name={`description-${i}`}
              defaultValue={s.description ?? ""}
              maxLength={300}
              placeholder="Description (optional)"
              aria-label="Description"
              readOnly={removed}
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
          readOnly={removed}
        />
      </div>
      <RemoveToggle name={`remove-${i}`} removed={removed} onToggle={setRemoved} />
    </div>
  );
}

/** Open or closed, as the setup week editor (design v3 "Switches"): on = open. `closed-…` is
 * "on" when closed, the form shape the parser reads. */
function OpenSwitch({
  name,
  closed,
  onToggle,
  label,
  disabled,
}: {
  name: string;
  closed: boolean;
  onToggle: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <>
      {closed && <input type="hidden" name={name} value="on" />}
      <Switch type="button" on={!closed} label={label} onClick={onToggle} disabled={disabled} />
    </>
  );
}

/** Pure: "09:00" → minutes; "24:00" or junk → 0 (midnight). */
function minutesOf(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  return m ? (Number(m[1]) * 60 + Number(m[2])) % (24 * 60) : 0;
}
const hhmmOf = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** As a clock shows it: "9:00 AM", "12:30 PM" (as the setup week editor). */
function clockLabel(m: number): string {
  const h = Math.floor(m / 60) % 24;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => ({
  value: i * 30,
  label: clockLabel(i * 30),
}));

/** A time in Waggle's own dropdown, every half hour (never the browser's time box, 2 Dec);
 * a time Google has off the half hour stays in the list. Posts HH:MM. */
function TimeField({ name, initial, label }: { name: string; initial: string; label: string }) {
  const [value, setValue] = useState(() => minutesOf(initial));
  const options =
    value % 30 === 0
      ? HALF_HOURS
      : [...HALF_HOURS, { value, label: clockLabel(value) }].sort((a, b) => a.value - b.value);
  return (
    <>
      <input type="hidden" name={name} value={hhmmOf(value)} />
      <MenuSelect
        value={value}
        options={options}
        onChange={setValue}
        label={label}
        className="w-[6.5rem] tabular-nums"
      />
    </>
  );
}

/** A quiet "Remove" (no checkbox, design.md §4): the row dims, and "Undo" brings it back. */
function RemoveToggle({
  name,
  removed,
  onToggle,
}: {
  name: string;
  removed: boolean;
  onToggle: (removed: boolean) => void;
}) {
  return (
    <>
      {removed && <input type="hidden" name={name} value="on" />}
      <Button type="button" variant="quiet" onClick={() => onToggle(!removed)}>
        {removed ? "Undo" : "Remove"}
      </Button>
    </>
  );
}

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
          <ServiceRow key={i} i={i} service={s} />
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
          <AttributeField key={a.id} attribute={a} />
        ))}
      </div>
    </ListingEdit>
  );
}

const ATTRIBUTE_OPTIONS = [
  { value: "", label: "Not set" },
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
] as const;

/** One yes/no fact, in Waggle's own dropdown; the hidden input carries it in the form. */
function AttributeField({ attribute }: { attribute: ListingAttribute }) {
  const [value, setValue] = useState<"" | "yes" | "no">(
    attribute.value === null ? "" : attribute.value ? "yes" : "no",
  );
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span>{attribute.label}</span>
      <input type="hidden" name={`attr-${attribute.id}`} value={value} />
      <MenuSelect
        value={value}
        options={ATTRIBUTE_OPTIONS}
        onChange={setValue}
        label={attribute.label}
        className="w-28"
      />
    </div>
  );
}

const PHOTO_OPTIONS = PHOTO_CATEGORIES.map((c) => ({ value: c, label: PHOTO_LABEL[c] }));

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
  const [fileName, setFileName] = useState<string | null>(null);
  const [category, setCategory] = useState<(typeof PHOTO_CATEGORIES)[number]>("AT_WORK");
  const input = useRef<HTMLInputElement>(null);
  async function pick(file: File | undefined) {
    setProblem(null);
    setUrl("");
    if (!file) return;
    setFileName(file.name);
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
          ref={input}
          type="file"
          accept="image/jpeg,image/png"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {fileName ? "Choose another photo" : "Choose a photo"}
        </Button>
        {fileName && <span className="meta max-w-48 truncate">{fileName}</span>}
        <input type="hidden" name="category" value={category} />
        <MenuSelect
          value={category}
          options={PHOTO_OPTIONS}
          onChange={setCategory}
          label="Where it shows"
          className="w-40"
        />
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
