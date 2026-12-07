// Combined onboarding, part 4 (decision 2, approved 5 Dec): the words on Walter's Free home
// (FreeHome, step 12) when it is a Free owner's Today. Every number comes from the Inbox; nothing
// is made up (rule 8). Pure, tested; client-safe.

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;

/** Walter's card title: "Follow up on these 13", one message: "Follow up on this one". */
export function followUpTitle(count: number): string {
  return count === 1 ? "Follow up on this one" : `Follow up on these ${count}`;
}

/** The card's line: written replies wait for a tap; otherwise Waggle is still writing them. */
export function followUpLine(replyReady: boolean): string {
  return replyReady
    ? "Replies are written and waiting for you."
    : "Waggle is writing the replies. Open them to check and send.";
}

/** A row's age, short as Walter's: "12 min", "20 h", "1 d". */
export function shortAge(receivedAt: string, now: Date): string {
  const ms = Math.max(0, now.getTime() - Date.parse(receivedAt));
  if (ms < HOUR_MS) return `${Math.max(1, Math.floor(ms / MIN_MS))} min`;
  if (ms < DAY_MS) return `${Math.floor(ms / HOUR_MS)} h`;
  return `${Math.floor(ms / DAY_MS)} d`;
}

/** The honey banner when one place is connected: "Only Facebook is connected". */
export function onlyConnectedTitle(platformName: string): string {
  return `Only ${platformName} is connected`;
}

/** Its line, naming the next place: "Messages on Instagram aren't reaching you here." */
export function notReachingLine(nextName: string | null): string {
  return nextName
    ? `Messages on ${nextName} aren't reaching you here.`
    : "Messages on your other accounts aren't reaching you here.";
}

/** Walter's Free home greeting: "Welcome back, Sam's Studio", or just "Welcome back". */
export function welcomeBack(name: string | null): string {
  return name ? `Welcome back, ${name}` : "Welcome back";
}
