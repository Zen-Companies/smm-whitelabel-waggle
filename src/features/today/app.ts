import "server-only";
import { REPLY_MAX, UNDO_WINDOW_MS } from "@/features/approvals";
import { loadReplyLimitToday } from "@/features/billing";
import { loadIdleNotice } from "@/features/idle";
import { loadWeekView } from "@/features/weekly";
import {
  followUpLine,
  followUpTitle,
  loadFreeToday,
  showsFreeToday,
  welcomeBack,
} from "@/features/setup/app";
import { getCurrentTenant } from "@/features/tenants";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { loadTodayPage } from "./load";
import { greetingFor } from "./today";

// Today for the phone app's endpoint (features/mobile), as plain data: the website's own loads,
// laid out by todayLayout(). Nothing priced, and no way to a plan: the app doesn't sell plans.

/** The viewer's hour, in their own time zone. */
function hourIn(timeZone: string, now: Date): number {
  const hour = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone })
    .formatToParts(now)
    .find((p) => p.type === "hour")?.value;
  return Number(hour ?? now.getUTCHours());
}

/**
 * Today. A Free owner's Today is Walter's Free home instead (`free: true`): today.loadFreeToday.
 */
export async function loadTodayForApp() {
  if (await showsFreeToday(await getCurrentTenant())) return { free: true as const };
  const { tenant, data, activity, layout, catchUp, canSend } = await loadTodayPage();
  const [idle, plan, week] = await Promise.all([
    loadIdleNotice(tenant),
    loadReplyLimitToday(tenant.organizationId),
    loadWeekView(tenant.id, data.gaps),
  ]);
  return {
    free: false as const,
    /** "Good morning", by the viewer's clock. */
    greeting: greetingFor(hourIn(await viewerTimeZone(), new Date())),
    ...layout,
    /** Caught up: what Waggle did today (CaughtUpCard). */
    activity,
    /** Your week: the latest check-up, Check now's first state, the questions not covered. */
    week,
    /** First connect's catch-up (19/20 Nov). */
    catchUp,
    /** The note after an idle disconnect: its words and the accounts to reconnect. */
    idle: idle && {
      title: idle.copy.title,
      body: idle.copy.body,
      platforms: idle.platforms,
      canConnect: idle.canConnect,
    },
    /** Replies running low: the words, without the way to a plan. */
    planNote: plan && { title: plan.note.title, body: plan.note.body },
    /** Viewers see the replies but can't send them, or check the week. */
    canSend,
    replyMax: REPLY_MAX,
    undoMs: UNDO_WINDOW_MS,
  };
}

/** Walter's Free home, without the plan, its price or the locked rows (`free: false`: Today). */
export async function loadFreeTodayForApp() {
  const tenant = await getCurrentTenant();
  if (!(await showsFreeToday(tenant))) return { free: false as const };
  const shown = await loadFreeToday(tenant, new Date());
  if (shown.kind === "engagement") {
    // Named one by one: the home also carries Solo's price, never in an answer.
    const { brandName, platformId, platformName, connected, postsFound, waiting, first, posts } =
      shown.home;
    return {
      free: true as const,
      kind: "engagement" as const,
      home: { brandName, platformId, platformName, connected, postsFound, waiting, first, posts },
    };
  }
  return {
    free: true as const,
    ...shown,
    welcome: welcomeBack(tenant.name?.trim() || null),
    /** The messages card: "Follow up on these 3", and whether replies are written. */
    title: followUpTitle(shown.queue.length),
    line: followUpLine(shown.ready.length > 0),
  };
}
