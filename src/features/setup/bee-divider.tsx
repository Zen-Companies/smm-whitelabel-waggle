import { BeeBody } from "@/components/app/bee";

// The line between What's waiting's two columns (Febron, 2 Dec): a dotted honey trail with the
// bee flying slowly up and down it. On a phone, a short trail across with the bee resting on it.
// Motion stops with reduced motion (globals.css).

export function BeeDivider() {
  return (
    <>
      <div aria-hidden className="relative hidden w-8 self-stretch md:block">
        <span className="border-honey/60 absolute inset-y-2 left-1/2 border-l-2 border-dashed" />
        <span className="bee-patrol absolute left-1/2 -ml-3">
          <svg width="24" height="16" viewBox="0 0 24 16" className="-rotate-90">
            <BeeBody />
          </svg>
        </span>
      </div>
      <div aria-hidden className="flex items-center gap-3 md:hidden">
        <span className="border-honey/60 flex-1 border-t-2 border-dashed" />
        <svg width="24" height="16" viewBox="0 0 24 16" className="bee-rest">
          <BeeBody />
        </svg>
        <span className="border-honey/60 flex-1 border-t-2 border-dashed" />
      </div>
    </>
  );
}
