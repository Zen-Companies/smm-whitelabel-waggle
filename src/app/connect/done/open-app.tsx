"use client";

import { useEffect } from "react";
import { buttonVariants } from "@/components/ui/button";

/** Opens the phone app by itself; some phones only do it on a tap, so the link stays. */
export function OpenApp({ href }: { href: string }) {
  useEffect(() => {
    window.location.assign(href);
  }, [href]);
  return (
    <a href={href} className={buttonVariants({ variant: "primary" })}>
      Back to Waggle
    </a>
  );
}
