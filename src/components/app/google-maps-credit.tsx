import { cn } from "cn";

/**
 * "Google Maps", shown with Google's place details where there's no Google map (Places API
 * policies: text attribution, never translated or wrapped, Roboto or the system sans at 400,
 * #5E5E5E on light / white on dark, 12px at least). Placed in the same box as the details.
 */
export function GoogleMapsCredit({ className }: { className?: string }) {
  return (
    <span
      translate="no"
      className={cn(
        "text-[12px] font-normal tracking-normal whitespace-nowrap text-[#5E5E5E] [:root[data-theme=dark]_&]:text-white",
        className,
      )}
      style={{ fontFamily: "Roboto, system-ui, sans-serif" }}
    >
      Google Maps
    </span>
  );
}
