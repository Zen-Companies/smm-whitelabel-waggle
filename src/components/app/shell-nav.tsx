"use client";

import {
  BarChart3,
  BookOpen,
  House,
  Inbox,
  Newspaper,
  Settings,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";
import { isActive, shellTabs, tabLabel } from "./nav-items";

// Combined onboarding, part 4 (decision 8, approved 5 Dec; QUIET_PATH_ENABLED): Walter's tabs.
// A computer gets the sidebar with all eight (his D1, plus Automations and Contacts since 11 Dec);
// a phone the bottom bar with five, Automations, Contacts and Settings under the avatar. The current tab carries
// Walter's honey mark.

const ICONS: Record<string, LucideIcon> = {
  "/today": House,
  "/inbox": Inbox,
  "/contacts": Users,
  "/posts": Newspaper,
  "/automations": Zap,
  "/insights": BarChart3,
  "/teach": BookOpen,
  "/settings": Settings,
};

function Count({ n, className }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <span
      aria-label={`${n} need you`}
      className={cn(
        "bg-honey rounded-full px-1.5 text-xs leading-4 font-bold text-[#17140f]",
        className,
      )}
    >
      {n}
    </span>
  );
}

/** The desktop sidebar's tabs (Walter's D1). */
export function SideNav({ inboxCount }: { inboxCount: number }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {shellTabs("desktop").map((item) => {
        const Icon = ICONS[item.href] ?? House;
        const active = isActive(item, pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex min-h-11 items-center gap-3 rounded-[10px] px-3 text-[15px] font-medium no-underline transition-colors duration-150",
              active
                ? "bg-honey-tint text-ink font-semibold"
                : "text-ink-2 hover:bg-subtle hover:text-ink",
            )}
          >
            {active && (
              <span
                aria-hidden
                className="bg-honey absolute inset-y-2 left-0 w-[3px] rounded-full"
              />
            )}
            <Icon className="size-[19px] shrink-0" strokeWidth={active ? 2.2 : 1.8} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.href === "/inbox" && <Count n={inboxCount} />}
          </Link>
        );
      })}
    </nav>
  );
}

/** The phone's bottom bar: five tabs, the current one underlined in honey (Walter's). */
export function ShellBottomTabs({ inboxCount }: { inboxCount: number }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="border-line bg-surface fixed inset-x-0 bottom-0 z-40 flex border-t pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {shellTabs("phone").map((item) => {
        const Icon = ICONS[item.href] ?? House;
        const active = isActive(item, pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            aria-label={tabLabel(item, "phone") === item.label ? undefined : item.label}
            className={cn(
              "relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 text-center text-xs leading-tight font-semibold no-underline",
              active ? "text-ink" : "text-ink-3",
            )}
          >
            {active && (
              <span
                aria-hidden
                className="bg-honey absolute inset-x-4 top-0 h-[3px] rounded-b-full"
              />
            )}
            <Icon className="size-[21px]" strokeWidth={active ? 2.2 : 1.8} aria-hidden />
            <span className="max-w-full truncate">{tabLabel(item, "phone")}</span>
            {item.href === "/inbox" && (
              <Count n={inboxCount} className="absolute top-1.5 left-[calc(50%+6px)]" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
