"use client";

import { useState } from "react";
import { cn } from "cn";
import { COUNTRIES, DEFAULT_COUNTRY, flagOf, normalizePhone, SMS_CONSENT_TEXT } from "@/lib/phone";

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
        <div className="flex gap-2">
          <label htmlFor={`${id}-country`} className="sr-only">
            Country
          </label>
          <select
            id={`${id}-country`}
            name="phoneCountry"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="field w-[6.5rem] shrink-0"
          >
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {flagOf(c.code)} +{c.dial}
              </option>
            ))}
          </select>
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
            className={cn("field min-w-0 flex-1", error && "border-danger")}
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
