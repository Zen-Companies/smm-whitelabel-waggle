"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

// The bar pinned to the bottom of the window (board "What you missed fits one screen", option B,
// approved 2 Dec). Rendered into <body>: an animated parent (part-in) would otherwise trap a
// fixed element inside it. Full width, the page's own colour and a thin line on top, so it reads as
// the page's footer; its content lines up with the page's column. Room under the page's content
// so nothing hides behind it, and on a phone room on the right for the Feedback button.

const noop = () => () => {};

export function PinnedBar({ children }: { children: ReactNode }) {
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  return (
    <>
      <div aria-hidden className="h-36 md:h-20" />
      {mounted &&
        createPortal(
          <div className="border-line bg-page/95 fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur-sm">
            <div className="mx-auto flex w-full max-w-[1080px] py-3 pr-24 pl-4 md:px-8 md:py-4">
              {children}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
