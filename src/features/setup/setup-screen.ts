import "server-only";
import * as Sentry from "@sentry/nextjs";
import { redirect } from "next/navigation";
import { orgOnFree } from "@/features/billing";
import { pullsPastDms } from "@/features/catch-up";
import { loadKnowFaster, loadReadingHold } from "@/features/knowledge-base";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { getSocialProvider } from "@/lib/social";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { aiScreenToOpen, isAiScreen, type AiScreen } from "./ai-flow";
import { loadTeachWay } from "./ai-screens";
import { loadAnswerQueue } from "./answer-queue";
import { nameBrandFromProfile } from "./brand-name-server";
import {
  askedAgo,
  bubbleWords,
  draftedLine,
  firstNameOnly,
  moreDmsLine,
  pickFirstReply,
} from "./card-first";
import { firstNameOf } from "./copy";
import { loadDayPost } from "./day/store";
import { postDays } from "./day-strip";
import { waitingFinding } from "./engagement-path";
import { loadConnected } from "./first-post-data";
import { nextScreen, openScreen, setupEntry, stepsDone } from "./flow";
import { loadOnItsOwn, type OnItsOwnData } from "./on-its-own-data";
import { messagesUnknown, wantTag } from "./quiet-path";
import type { QuietScreen } from "./quiet-view";
import { ensureReadPath, loadReadState } from "./read-answers";
import type { SetupChatProps } from "./setup-chat";
import { flowFactsOf, loadSetupData, type SetupData } from "./setup-data";
import { isStartPath, type StartPath } from "./start-path";
import type { MorePlace, Step2StoryProps } from "./step2-story";

// What /setup shows right now, as plain data: which screen, and everything it says. SetupView
// draws it; the phone app draws its own (setup.loadSetupScreen).

interface Common {
  /** Which of the 3 steps are done. */
  done: [boolean, boolean, boolean];
  /** Started the free month with a card (card-first, approved 30 Nov). */
  cardFirst: boolean;
  onFree: boolean;
  /** Opened from the app once onboarding is done, not inside onboarding. */
  inApp: boolean;
}

export type SetupScreenData =
  | { kind: "not-allowed"; brandName: string }
  /** Set up with your AI (approved 30 Nov); the screen loads the rest itself. */
  | (Common & {
      kind: "ai";
      screen: AiScreen;
      tenantId: string;
      businessName: string | null;
      /** Opened from Business info, where it goes back to. */
      fromApp: boolean;
      connected: boolean;
      platform: string;
      found: number | null;
      reading: boolean;
    })
  /** Signed in at the platform, the account is on its way. */
  | (Common & { kind: "connecting" })
  /** Card-first: the first real reply. */
  | (Common & {
      kind: "first-reply";
      note: string | null;
      reply: {
        name: string;
        ago: string;
        message: string;
        reply: string;
        pair: string;
        more: string | null;
      };
    })
  /** Connected moments ago: its read is about to start. */
  | (Common & {
      kind: "starting";
      mayReply: boolean;
      platformId: string;
      platform: string;
      handle: string;
    })
  /** Step 2: the reading, then what was found. */
  | (Common & {
      kind: "results";
      mayReply: boolean;
      story: Omit<Step2StoryProps, "more" | "choice"> & {
        /** `upgrade`: Free with its account used, so this place needs a plan. */
        more: (Omit<MorePlace, "upgradeHref"> & { upgrade: boolean })[];
        choice: { startPath: StartPath | null } | null;
      };
    })
  /** Step 3: the conversation with Waggle, and its end. */
  | (Common & { kind: "chat"; note: string | null; chat: SetupChatProps });

/** `requested`: a screen asked for (a link). `connecting`: the platform whose sign-in came back. */
export async function loadSetupScreen({
  requested,
  connecting,
}: {
  requested: string | null;
  connecting?: string;
}): Promise<SetupScreenData> {
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "brand.settings")) return { kind: "not-allowed", brandName: tenant.name };
  const db = getServiceClient();
  const now = new Date();
  // Hotfix 8 Dec (owner: "the disconnection of context makes users confused"): once onboarding is
  // done, /setup never replays onboarding's screens. It opens the Worker Bee assistant ("Check
  // Waggle's answers") as an app screen, or Today when that's done too.
  const [{ data: ob }, { count: accounts }] = await Promise.all([
    db.from("tenants").select("onboarding_done_at, setup_done_at").eq("id", tenant.id).single(),
    db
      .from("social_accounts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("status", "active"),
  ]);
  // Nothing connected (every account removed later): setup still starts at Connect.
  const inApp = quietPathEnabled() && !!ob?.onboarding_done_at && (accounts ?? 0) > 0;
  // Set up with your AI (9 Dec): Teach Waggle, Business info opens Connect your AI and its review
  // in the app too (not the choice, which is onboarding's).
  const aiInApp = isAiScreen(requested) && requested !== "teach";
  if (inApp && requested !== "chat" && requested !== "done" && !aiInApp) {
    redirect(ob?.setup_done_at ? "/today" : "/setup?screen=chat");
  }
  const [user, firstLoad, onFree] = await Promise.all([
    getCurrentUser(),
    loadSetupData(db, { tenantId: tenant.id, organizationId: tenant.organizationId, now }),
    orgOnFree(db, tenant.organizationId),
  ]);
  // Card-first (approved 30 Nov): started the free month with a card. The honeycomb, the first
  // real reply and the time-saved line are theirs; Free mode keeps setup as it was.
  const cardFirst = !onFree;
  let d = firstLoad;
  // Set up with your AI (approved 30 Nov): its screens open without a connected account too
  // (skipped or failed connecting: "Set up with your AI anyway").
  const aiAsked = isAiScreen(requested);
  if (!aiAsked && setupEntry({ connected: d.connected, connecting: !!connecting }) === "welcome") {
    redirect("/connect");
  }
  // Right after connect the brand is named from the best source (the exact page name, else the AI
  // profile's suggestion or the display name as a guess step 3 confirms). No name screen (24 Nov).
  if (d.namePending && d.connected) {
    const naming = await nameBrandFromProfile({ db, social: getSocialProvider }, tenant.id);
    if (naming.named) {
      d = await loadSetupData(db, {
        tenantId: tenant.id,
        organizationId: tenant.organizationId,
        now,
      });
    }
  }
  const firstName = firstNameOf(user.user_metadata?.full_name, user.email);
  const facts = flowFactsOf(d);
  const done = stepsDone({ connected: d.connected, saved: d.savedScreen, finished: d.finished });

  const common = { done, cardFirst, onFree, inApp };

  // Right after connecting: "Now teach Waggle your answers. How?", then the AI way's screens.
  // With QUIET_PATH_ENABLED (Walter's combined onboarding, live) setup never opens these by itself:
  // the way in is Teach Waggle, Business info's "Set up with your AI".
  if (d.connected || aiAsked) {
    const way = await loadTeachWay(db, tenant.id);
    const aiScreen = aiScreenToOpen({
      requested,
      teachWay: way.teachWay,
      reviewed: way.reviewed,
      finished: d.finished,
      savedScreen: d.savedScreen,
      auto: !quietPathEnabled(),
    });
    if (aiScreen) {
      const p = d.progress;
      return {
        ...common,
        kind: "ai",
        screen: aiScreen,
        tenantId: tenant.id,
        businessName: d.namePending ? null : d.brandName,
        fromApp: d.finished || inApp,
        connected: d.connected,
        platform: d.platform,
        found: p ? p.commentsFound + p.messagesFound : null,
        reading: !!p && p.phase !== "ready",
      };
    }
  }

  if (!d.connected) return { ...common, kind: "connecting" };

  // The first real reply (card-first): the newest missed DM Waggle wrote a reply for that can still
  // be answered, else a comment. None (or nobody here may send): the screen is skipped.
  const mayReply = can(tenant.role, "replies.approve");
  const first =
    cardFirst && !d.finished && mayReply
      ? pickFirstReply([...d.batches.money, ...d.batches.rest])
      : null;
  const note = cardFirst ? draftedLine(d.replies.drafted) : null;
  if (requested === "first" && first) {
    const r = first.reply;
    return {
      ...common,
      kind: "first-reply",
      note,
      reply: {
        name: firstNameOnly(r.author),
        ago: askedAgo(r.receivedAt, now),
        message: r.text,
        reply: r.reply,
        pair: `${r.itemId}:${r.draftId}`,
        more: moreDmsLine(first.moreDms),
      },
    };
  }

  const screen = openScreen({
    requested: requested === "first" ? "chat" : requested,
    saved: d.savedScreen,
    facts,
  });
  const after = nextScreen(screen, facts);

  // Step 2: the reading, then one Results card (board "Replica update", approved 23 Nov). One
  // screen, "missed"; old links to its parts (wanted, replies) open the results.
  if (screen === "missed") {
    const p = d.progress;
    const handle = p?.handle ? `@${p.handle.replace(/^@/, "")}` : d.platform;
    if (!p && d.startingRead) {
      return {
        ...common,
        kind: "starting",
        mayReply,
        platformId: d.platformId,
        platform: d.platform,
        handle: d.handle ?? d.platform,
      };
    }
    // Quiet accounts (board approved 4 Dec): Worker Bee's questions while Waggle reads, the path
    // saved once the read is done, and, behind QUIET_PATH_ENABLED, "Your page is quiet".
    const [read, know, readingHold, dayPost] = await Promise.all([
      quietRead(db, {
        tenantId: tenant.id,
        organizationId: tenant.organizationId,
        d,
        now,
      }),
      // Know the business faster (10 Dec); it never blocks the page. Also once the read is done
      // (onboarding PA, 11 Dec): a question still open keeps the reading screen, and its answer
      // (Search again's new card, the website) must show. Only the reading screen shows it.
      p
        ? loadKnowFaster(db, tenant.id, p.platform).catch((e: unknown) => {
            Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "know_faster" } });
            return null;
          })
        : null,
      // The reading screen waits for the Google search (owner, 11 Dec), from the server's state
      // (the read's ready_at and the listing), as the poll does: a reload holds the same way.
      p
        ? loadReadingHold(db, tenant.id, p.readyAt ?? null, now).catch((e: unknown) => {
            Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "reading_hold" } });
            return null;
          })
        : null,
      // The post approved in Your day with Waggle (17 Dec); its screens are the quiet path's.
      quietPathEnabled() && can(tenant.role, "posts.write") ? loadDayPost(db, tenant.id) : null,
    ]);
    const hold = readingHold?.hold ?? "go";
    return {
      ...common,
      kind: "results",
      mayReply,
      story: {
        firstName,
        brandName: d.namePending ? null : d.brandName,
        platform: d.platform,
        handle,
        progress: p,
        readBefore: d.readBefore,
        readAgain: d.readAgain,
        pastDms: !!p && pullsPastDms(p.platform),
        dmAccessMissing: p?.dmAccessMissing ?? false,
        locked: d.missed.lostDms,
        lockedSpam: d.missed.lockedSpam,
        closeToday: d.missed.closeToday,
        dmsOpen: d.missed.dmsOpen,
        commentsOpen: d.missed.commentsOpen,
        reviewsOpen: d.missed.reviewsOpen,
        replies: [...d.batches.money, ...d.batches.rest].filter((r) => !r.approved).length,
        needYou: d.waiting.length,
        more: d.more,
        days: d.strip,
        now: now.toISOString(),
        into3: after ?? "chat",
        firstReply: !!first,
        bubbles: cardFirst ? bubbleWords(d.wanted.topics) : null,
        // Free is back (1 Dec): the merged screen, answered one at a time on /missed/answer.
        freeAsk:
          onFree && mayReply
            ? {
                waiting:
                  (pullsPastDms(p?.platform ?? "") ? d.missed.closeToday : d.missed.dmsOpen) +
                  d.missed.commentsOpen,
              }
            : null,
        atResults: requested === "wanted" || requested === "replies",
        choice: read.choice,
        quiet: read.quiet,
        onItsOwn: read.onItsOwn ?? null,
        know,
        hold,
        dayPost: dayPost && { text: dayPost.text, photo: dayPost.photo, things: dayPost.things },
      },
    };
  }

  // Step 3 is a conversation with Waggle (board approved 23 Nov): one thread, and its end.
  if (screen === "chat" || (requested === "done" && d.finished)) {
    // Step 2's "Skip for now" finished setup without step 3: the chat is never shown. Only once
    // onboarding is done (staging QA, 10 Dec): before, the onboarding gate sent the Inbox straight
    // back here, endlessly; the chat's end card then offers the way out instead.
    if (
      d.finished &&
      d.chat.saved.skippedAnswers &&
      (ob?.onboarding_done_at || !quietPathEnabled())
    ) {
      redirect("/inbox");
    }
    const saved =
      d.finished && !d.chat.saved.mode ? { ...d.chat.saved, mode: d.replyMode } : d.chat.saved;
    return {
      ...common,
      kind: "chat",
      note,
      chat: {
        cardFirst,
        firstName,
        brandName: d.brandName,
        namePending: d.namePending,
        nameTag: d.nameTag,
        tenantId: tenant.id,
        platformWord: d.platform,
        saved,
        log: d.chat.log,
        kind: d.chat.kind,
        kindWords: d.chat.kindWords,
        facts: d.chat.facts,
        known: d.chat.known,
        answers: d.chat.answers,
        replies: [...d.batches.money, ...d.batches.rest],
        unchecked: d.unchecked,
        writing: d.replies.writing,
        outOfReplies: d.replies.outOfReplies,
        readBefore: d.readBefore,
        waiting: d.waiting,
        autoAllowed: d.autoAllowed,
        topics: d.askFirst,
        custom: d.askFirstCustom,
        suggested: d.chat.suggested,
        urgent: d.chat.urgent,
        wanted: d.wanted.topics.map((t) => ({ label: t.label, count: t.count, muted: t.muted })),
        buyers: d.wanted.count,
        finished: d.finished,
        onboardingOpen: quietPathEnabled() && d.finished && !ob?.onboarding_done_at,
        canSend: mayReply,
      },
    };
  }

  // Every screen opens as step 2's story or step 3's chat (old ones included).
  redirect("/setup");
}

/**
 * What step 2 needs after a fresh read (not one read before): the owner's pick after the scan
 * (combined onboarding, 5 Dec; with QUIET_PATH_ENABLED, since engagement opens the quiet path's
 * screens) and, for engagement, "What Waggle found". The read's path (busy, quiet or new) is still
 * saved from the data here, so the results email goes out as before. Never breaks the page: a
 * failure leaves today's screens (ids only to Sentry).
 */
async function quietRead(
  db: ServiceClient,
  input: { tenantId: string; organizationId: string; d: SetupData; now: Date },
): Promise<{
  quiet: QuietScreen | null;
  choice: { startPath: StartPath | null } | null;
  /** Automations round 2 (9 Dec): "Waggle can do these on its own", until answered. */
  onItsOwn?: OnItsOwnData | null;
}> {
  const { d, now } = input;
  const p = d.progress;
  // Read before elsewhere (owner, 7 Dec): no numbers, but the owner still picks where to start
  // (Walter's choice), so the screen isn't a dead end.
  // "Get on top of my DMs" picked here stays in onboarding (owner, 10 Dec): the saved pick opens
  // 5a again after a reload, so it's read too.
  if (d.readBefore) {
    if (!quietPathEnabled()) return { quiet: null, choice: null };
    const startPath = await loadStartPath(db, input.tenantId).catch(() => null);
    return { quiet: null, choice: { startPath } };
  }
  if (!p) return { quiet: null, choice: null };
  try {
    const enabled = quietPathEnabled();
    const [state, startPath] = await Promise.all([
      loadReadState(db, input.tenantId),
      loadStartPath(db, input.tenantId),
    ]);
    const choice = enabled ? { startPath } : null;
    if (p.phase === "reading") return { quiet: null, choice };
    // Automations round 2 (approved 9 Dec): shown after the choice, on both paths. A failure only
    // skips the screen.
    // M3 (owner, 11 Dec): on every plan, a business without a card too (automations are free).
    const onItsOwn = enabled
      ? await loadOnItsOwn(db, {
          tenantId: input.tenantId,
          progress: p,
          businessName: d.namePending ? null : d.brandName,
        }).catch((err: unknown) => {
          Sentry.captureException(err, {
            extra: { tenantId: input.tenantId, step: "on_its_own" },
          });
          return null;
        })
      : null;
    const messages = p.commentsFound + p.messagesFound;
    const postsFound = p.postsFound ?? null;
    const path = await ensureReadPath(
      db,
      { tenantId: input.tenantId, organizationId: input.organizationId, actor: "system" },
      { messages, postsFound, readOk: !p.readFailed, messagesUnknown: messagesUnknown(p) },
      now,
    );
    // Onboarding fix 4: no path yet while Instagram keeps the messages private (step 2 shows "We
    // couldn't read your messages") or the same read is reading them.
    if (!path || !enabled) return { quiet: null, choice, onItsOwn };
    // A busy page shows its engagement screen only once the owner picks it.
    if (path === "busy" && startPath !== "engagement") return { quiet: null, choice, onItsOwn };
    const { tag, guessed } = wantTag(state.answers, {
      postsFound,
      messagesFound: messages,
      followers: null,
    });
    // Part 3 (Q1): what can still be answered now, and every place connected ("Only on …").
    const [queue, accounts] = await Promise.all([
      loadAnswerQueue(db, input.tenantId, now),
      loadConnected(db, input.tenantId),
    ]);
    return {
      choice,
      onItsOwn,
      quiet: {
        path: path === "new" ? "new" : "quiet",
        busy: path === "busy",
        tag,
        guessed,
        brandName: d.namePending ? null : d.brandName,
        postsFound,
        postDays: postDays(p.postTimes ?? [], now),
        messageDays: d.strip.map((day) => day.dms + day.comments),
        messages,
        platformId: p.platform,
        platform: d.platform,
        handle: p.handle ? `@${p.handle.replace(/^@/, "")}` : null,
        connected: [...new Set(accounts.map((a) => a.platform))],
        waitingNow: waitingFinding(
          queue.map((q) => ({ receivedAt: q.receivedAt, text: q.text, hasDraft: !!q.draft })),
          now,
        ),
      },
    };
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: input.tenantId, step: "quiet_read" } });
    return { quiet: null, choice: null };
  }
}

/** The owner's pick after the scan (tenants.start_path), or null before they pick. */
async function loadStartPath(db: ServiceClient, tenantId: string): Promise<StartPath | null> {
  const { data, error } = await db.from("tenants").select("start_path").eq("id", tenantId).single();
  if (error) throw new Error(`tenants start_path lookup failed: ${error.message}`);
  return isStartPath(data.start_path) ? data.start_path : null;
}
