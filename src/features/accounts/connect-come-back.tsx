"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { comeBackAction } from "./connect-insight";
import {
  CAME_BACK_EVENT,
  connectFormPlatform,
  forgetTap,
  markScreenStart,
  noteConnectTap,
  readTap,
  rememberTap,
  type CameBack,
} from "./connect-tap";
import { reportConnectCameBack } from "./connect-trace-actions";

/**
 * Renders nothing (owner's request, 8 Dec). In the app's and setup's layouts:
 * - counts the time on each screen, for the tap;
 * - on any connect form's submit (a hidden `platform` and a button), sends the browser's details
 *   with it and remembers the tap;
 * - when the page loads or becomes visible again with a tap remembered and no return in the
 *   address, asks the server to record the come-back once, and tells the Connect buttons on the
 *   page (CAME_BACK_EVENT) so they can ask "What happened?".
 */
export function ConnectComeBack() {
  const pathname = usePathname();

  useEffect(() => {
    markScreenStart();
  }, [pathname]);

  useEffect(() => {
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      const platform = connectFormPlatform(form);
      if (!platform) return;
      noteConnectTap();
      rememberTap(platform);
    };
    let busy = false;
    const check = (trigger: "load" | "visible") => {
      if (busy || document.visibilityState !== "visible") return;
      const marker = readTap();
      const action = comeBackAction(
        marker,
        Date.now(),
        new URLSearchParams(window.location.search),
        trigger,
      );
      if (action === "forget") forgetTap();
      if (action !== "report" || !marker) return;
      // Once per tap: forgotten before asking, so a second tab or event doesn't ask again.
      forgetTap();
      busy = true;
      void reportConnectCameBack(marker.platform)
        .then((r) => {
          if (r) window.dispatchEvent(new CustomEvent<CameBack>(CAME_BACK_EVENT, { detail: r }));
        })
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    };
    const onVisible = () => check("visible");
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) check("visible");
    };
    window.addEventListener("submit", onSubmit, true);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onShow);
    check("load");
    return () => {
      window.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  return null;
}
