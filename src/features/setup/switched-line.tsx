"use client";

import { useEffect } from "react";

// Fix 8 (approved 4 Dec): "✓ You're in Safari now. Connect Instagram." on Connect, once, after the
// one-time sign-in link opened it. The `switched` flag leaves the address at once, so a reload or
// a later visit doesn't say it again.

export function SwitchedLine({ text }: { text: string }) {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("switched")) return;
    url.searchParams.delete("switched");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
  }, []);
  return (
    <p
      role="status"
      className="border-success/30 bg-success-soft text-success rounded-xl border px-3 py-2 text-[14px] font-semibold"
    >
      ✓ {text}
    </p>
  );
}
