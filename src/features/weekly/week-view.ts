import { platformLabel } from "@/lib/social/platforms";
import type { CheckNowView } from "./actions";
import {
  answeredSplit,
  checkedLine,
  checkingLabel,
  couldntReadLine,
  firstRunLine,
  foundLine,
  quietLine,
  readingLine,
  usedTodayLine,
  vsLastWeek,
  waitingLine,
  weekRange,
} from "./copy";
import type { WeekCardData } from "./data";

// Today → "Your week" (board "Your week", approved 26 Nov), worked out from what it loaded. Pure:
// the website's card and the phone app's both read it. Words only: no price, no plan.

export type WeekView = ReturnType<typeof weekView>;

export function weekView(
  data: WeekCardData,
  zone: string,
  gaps: readonly { text: string; times: number }[],
) {
  const latest = data.latest;
  const s = latest?.summary ?? null;

  // Check now's first state: a run going, already used today, or ready.
  const initial: CheckNowView = data.active
    ? {
        kind: "checking",
        runId: data.active.runId,
        label: data.active.total ? checkingLabel(data.active.done, data.active.total) : "Checking…",
        note: readingLine(data.active.reading),
      }
    : !data.checkNow.open && data.checkNow.lastAt
      ? { kind: "used", line: usedTodayLine(new Date(data.checkNow.lastAt), zone) }
      : { kind: "idle" };

  const failed = s
    ? s.accounts.filter((a) => a.state === "failed").map((a) => platformLabel(a.platform))
    : [];
  const most = s ? Math.max(1, ...s.accounts.map((a) => a.count)) : 1;
  const answered = s ? s.answeredByWaggle + s.answeredByYou : 0;

  return {
    initial,
    /** Under the title: the week and when it was checked, or when the first check-up runs. */
    subtitle:
      latest && s
        ? {
            range: weekRange(new Date(latest.from), new Date(latest.to), zone),
            shortRange: weekRange(new Date(latest.from), new Date(latest.to), zone, "short"),
            checked: checkedLine(new Date(latest.finishedAt), s.accounts.length, zone),
            firstRun: null,
          }
        : {
            range: null,
            shortRange: null,
            checked: null,
            firstRun: firstRunLine(new Date(data.nextRun), zone),
          },
    /** Accounts it couldn't read: the line before "Reconnect". */
    couldntRead: failed.length > 0 ? couldntReadLine(failed) : null,
    /** Nothing came in. */
    quiet: s && s.cameIn === 0 ? quietLine(0) : null,
    tiles:
      s && s.cameIn > 0
        ? [
            { n: s.cameIn, label: "came in", sub: vsLastWeek(s.cameIn, s.previousCameIn) },
            {
              n: answered,
              label: "answered",
              sub: answeredSplit(s.answeredByWaggle, s.answeredByYou),
            },
            { n: s.waiting, label: "still waiting", sub: waitingLine(s.closingToday) },
            {
              n: s.found,
              label: "found that Waggle missed",
              short: "Waggle missed",
              sub: foundLine(s.found, s.tooOld),
            },
          ]
        : [],
    /** By account, each bar's share of the busiest. */
    accounts:
      s && s.cameIn > 0
        ? s.accounts.map((a) => ({
            id: a.id,
            platform: a.platform,
            label: platformLabel(a.platform),
            count: a.count,
            share: Math.round((a.count / most) * 100),
          }))
        : [],
    /** What people wanted. */
    topics: s && s.cameIn > 0 ? s.topics : [],
    gaps,
    gapsTitle: gaps.length
      ? `${gaps.length} ${gaps.length === 1 ? "question" : "questions"} your answers don't cover`
      : null,
  };
}
