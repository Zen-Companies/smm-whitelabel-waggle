"use client";

import { useState } from "react";
import { MenuSelect } from "@/components/ui/menu-select";
import { cn } from "cn";
import { COUNTRIES, DEFAULT_COUNTRY, normalizePhone, SMS_CONSENT_TEXT } from "@/lib/phone";

// The mobile number and the SMS consent checkbox (board "Mobile number and SMS consent",
// approved 2 Dec): one piece for sign-up, the screen after Google and Settings → Account. The
// number is required; the checkbox is unticked, optional, and says exactly what's agreed to.
// Posts phoneCountry, phone and smsConsent ("on" when ticked).

export function PhoneFields({
  defaultCountry = DEFAULT_COUNTRY,
  defaultPhone = "",
  defaultConsent = false,
  consentLabel = SMS_CONSENT_TEXT,
  id = "phone",
  why,
}: {
  defaultCountry?: string;
  defaultPhone?: string;
  defaultConsent?: boolean;
  /** Settings shows a shorter line; sign-up the full wording. */
  consentLabel?: string;
  id?: string;
  /** A line under the label saying what the number is for (sign-up). */
  why?: string;
}) {
  const [country, setCountry] = useState(defaultCountry);
  const [error, setError] = useState<string | null>(null);
  const check = (value: string) => {
    const r = normalizePhone(country, value);
    setError(r.ok ? null : r.error);
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-medium">
          Mobile number
        </label>
        {why && (
          <p id={`${id}-why`} className="text-ink-3 -mt-1 text-xs">
            {why}
          </p>
        )}
        {/* One joined field (HIG pass, 7 Dec): the country picker (our MenuSelect, not the
            browser's) and the number share one 44px box with a hairline between them. The code
            sits in a small tile: flag emoji don't draw on Windows. */}
        <div
          className={cn(
            "border-line-strong bg-surface focus-within:border-ink flex min-h-11 items-stretch rounded-xl border transition-colors",
            error && "border-danger focus-within:border-danger",
          )}
        >
          <input type="hidden" name="phoneCountry" value={country} />
          <MenuSelect
            value={country}
            onChange={setCountry}
            label="Country"
            listWidth={240}
            options={COUNTRIES.map((c) => ({ value: c.code, label: `${c.name}  +${c.dial}` }))}
            display={(o) => {
              const c = COUNTRIES.find((x) => x.code === o.value);
              return (
                <span className="flex items-center gap-1.5">
                  <span className="bg-subtle text-ink-2 rounded-md px-1.5 py-0.5 text-[11px] font-bold tracking-wide">
                    {o.value}
                  </span>
                  <span className="text-ink font-medium">+{c?.dial}</span>
                </span>
              );
            }}
            className="!min-h-0 w-auto shrink-0 rounded-r-none !border-0 bg-transparent pr-2 pl-3"
          />
          <span aria-hidden className="bg-line my-2.5 w-px shrink-0" />
          <input
            id={id}
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            required
            maxLength={40}
            defaultValue={defaultPhone}
            placeholder={country === "US" || country === "CA" ? "(555) 201-8890" : "Your number"}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onBlur={(e) => (e.target.value ? check(e.target.value) : setError(null))}
            onChange={(e) => error && check(e.target.value)}
            className="text-ink placeholder:text-ink-4 min-w-0 flex-1 rounded-r-xl bg-transparent px-3 text-base outline-none sm:text-sm"
          />
        </div>
        {error && (
          <p id={`${id}-error`} role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
      </div>
      {/* The whole row is the tap target (HIG: 44px and up); the box itself 20px (7 Dec). */}
      <label className="border-line bg-surface flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 text-[13px] leading-snug">
        <input
          type="checkbox"
          name="smsConsent"
          defaultChecked={defaultConsent}
          className="accent-honey mt-px size-5 shrink-0"
        />
        <span className="text-ink-2">
          {consentLabel}{" "}
          <a
            href="https://gowaggle.ai/terms"
            target="_blank"
            rel="noreferrer"
            className="link-inline"
          >
            Terms
          </a>{" "}
          ·{" "}
          <a
            href="https://gowaggle.ai/privacy"
            target="_blank"
            rel="noreferrer"
            className="link-inline"
          >
            Privacy
          </a>
        </span>
      </label>
    </div>
  );
}
