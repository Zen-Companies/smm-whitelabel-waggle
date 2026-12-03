"use client";

import { loadStripe } from "@stripe/stripe-js";
import {
  CheckoutElementsProvider,
  ExpressCheckoutElement,
  PaymentElement,
  useCheckoutElements,
} from "@stripe/react-stripe-js/checkout";
import { useMemo, useState } from "react";
import { startPageCheckout } from "./plan-actions";

// Our own checkout page (board "Embedded checkout", approved 3 Dec): Stripe's form on
// app.gowaggle.ai. Apple Pay and Google Pay first (the Express Checkout buttons), then every other
// way to pay the Stripe account offers. Card details go straight to Stripe; errors show in place.

const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = key ? loadStripe(key) : null;

const BUTTON =
  "bg-honey hover:bg-honey-hover inline-flex min-h-12 w-full items-center justify-center rounded-xl px-4 text-[15px] font-semibold text-[#17140F] disabled:opacity-60";

export function CheckoutPageForm({
  orgId,
  plan,
  interval,
  ok,
  no,
  label,
}: {
  orgId: string;
  plan: string;
  interval: string;
  ok: string | null;
  no: string;
  /** "Start my free month" */
  label: string;
}) {
  // One checkout per page open (each is recorded as checkout_opened).
  const clientSecret = useMemo(
    () =>
      startPageCheckout({ orgId, plan, interval, ok, no }).then((r) => {
        if ("error" in r) throw new Error(r.error);
        return r.clientSecret;
      }),
    [orgId, plan, interval, ok, no],
  );
  if (!stripePromise) {
    return (
      <p role="alert" className="danger-box m-0">
        Payments aren&apos;t set up on this server yet.
      </p>
    );
  }
  return (
    <CheckoutElementsProvider
      stripe={stripePromise}
      options={{
        clientSecret,
        elementsOptions: {
          appearance: {
            theme: "stripe",
            variables: {
              colorPrimary: "#F6B21B",
              colorText: "#17140F",
              colorDanger: "#8C2A1E",
              borderRadius: "12px",
              fontFamily: "Inter, system-ui, sans-serif",
            },
          },
        },
      }}
    >
      <PayForm label={label} />
    </CheckoutElementsProvider>
  );
}

function PayForm({ label }: { label: string }) {
  const state = useCheckoutElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wallets, setWallets] = useState(false);

  if (state.type === "loading") {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <div className="skeleton h-12 rounded-xl" />
        <div className="skeleton h-40 rounded-xl" />
        <p className="text-ink-3 m-0 text-center text-sm">Loading Stripe&apos;s secure form…</p>
      </div>
    );
  }
  if (state.type === "error") {
    return (
      <p role="alert" className="danger-box m-0">
        {state.error.message}
      </p>
    );
  }
  const { checkout } = state;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const result = await checkout.confirm();
        // Success leaves for the card check and the next page; an error stays here, in place.
        if (result.type === "error") {
          setError(result.error.message);
          setBusy(false);
        }
      }}
    >
      {/* Apple Pay and Google Pay first (Febron, 3 Dec). */}
      <ExpressCheckoutElement
        onReady={(e) => setWallets(Object.values(e.availablePaymentMethods ?? {}).some(Boolean))}
        onConfirm={async (event) => {
          setError(null);
          const result = await checkout.confirm({ expressCheckoutConfirmEvent: event });
          if (result.type === "error") setError(result.error.message);
        }}
      />
      {wallets && (
        <div className="text-ink-3 flex items-center gap-3 text-xs" aria-hidden>
          <span className="bg-line h-px flex-1" />
          or pay another way
          <span className="bg-line h-px flex-1" />
        </div>
      )}
      <PaymentElement />
      <button type="submit" className={BUTTON} disabled={busy}>
        {busy ? "Starting…" : label}
      </button>
      {error && (
        <p role="alert" className="danger-box m-0">
          {error}
        </p>
      )}
    </form>
  );
}
