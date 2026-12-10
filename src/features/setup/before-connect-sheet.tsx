"use client";

import { useRouter } from "next/navigation";
import { Sheet } from "@/components/app/sheet";

/**
 * "Before you connect <Platform>" as a pop-up (HIG pass, 7 Dec, design.md §9.7): one decision
 * before leaving for the platform's sign-in, so a bottom sheet on a phone and a centred box on a
 * computer, over the Connect list. ×, Esc or the backdrop go back to the list (same as Pick another).
 * Replace, not push (onboarding audit, 10 Dec): closing it then the browser's Back used to open it
 * again; now Back goes to the page before Connect.
 */
export function BeforeConnectSheet({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  return (
    <Sheet
      labelledBy="before-connect-title"
      wide
      onClose={() => router.replace("/connect", { scroll: false })}
    >
      {children}
    </Sheet>
  );
}
