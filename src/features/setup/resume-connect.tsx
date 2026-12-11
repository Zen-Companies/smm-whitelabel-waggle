"use client";

import { useEffect, useRef } from "react";
import { platformLabel } from "@/lib/social/platforms";
import { ConnectSubmit } from "./connect-pending";

/**
 * Onboarding P10 (owner, 11 Dec): back on the first post from the free month's checkout with
 * ?connect=<platform>, it carries on connecting that platform (its sign-in, then back to the
 * post). Once per tab: the address loses ?connect= first, so Back never starts it again.
 */
export function ResumeConnect({
  platform,
  action,
}: {
  platform: string;
  action: (formData: FormData) => Promise<void>;
}) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const key = `waggle:resume-connect:${platform}`;
    const url = new URL(window.location.href);
    url.searchParams.delete("connect");
    window.history.replaceState(window.history.state, "", url.pathname + url.search);
    if (window.sessionStorage.getItem(key)) return;
    window.sessionStorage.setItem(key, "1");
    form.current?.requestSubmit();
  }, [platform]);
  return (
    <form ref={form} action={action} className="mx-auto w-full max-w-[640px] px-4 pt-3">
      <input type="hidden" name="platform" value={platform} />
      <input type="hidden" name="back" value="/setup/first-post" />
      <ConnectSubmit platform={platformLabel(platform)} className="text-ink-2 text-[13.5px]">
        Connect {platformLabel(platform)}
      </ConnectSubmit>
    </form>
  );
}
