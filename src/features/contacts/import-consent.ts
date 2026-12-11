import type { Contact, SocialProvider } from "@/lib/social/types";
import { SocialProviderError } from "@/lib/social/types";

// CSV import consent (help-center check, 11 Dec). Zernio's bulk import (`POST /v1/contacts/bulk`)
// takes no `isSubscribed` and answers only counts, and a new contact starts subscribed, so
// people imported without the owner's tick would still get broadcasts and sequences, which pick
// `isSubscribed: true`. After each import, every contact of it gets `isSubscribed` set with
// `PATCH /v1/contacts/{id}`: found by a tag only that import carries, which is removed again.

/** The tag that keeps people without the owner's tick out of broadcasts (contacts-panels.tsx). */
export const NOT_SUBSCRIBED_TAG = "not-subscribed";
const IMPORT_TAG_PREFIX = "waggle-import-";
/** Zernio lists 50 a page; an import is at most 1,000 people. */
const PAGE_SIZE = 50;
const MAX_PAGES = 25;
/** Updates side by side: well under Zernio's per-minute key limit for one import. */
const CONCURRENCY = 4;
const MAX_TRIES = 3;
const MAX_WAIT_SECONDS = 30;

/** How many tags a row shows before "+N" (contacts list, 11 Dec). */
export const ROW_TAG_LIMIT = 3;

/**
 * The tags a contact's row shows (pure): not "not-subscribed" (the row's status says it) and not
 * an import's own tag (it's removed a few seconds after the import); the first `ROW_TAG_LIMIT`,
 * and how many more there are.
 */
export function visibleTags(tags: string[]): { shown: string[]; more: number } {
  const kept = tags.filter((t) => t !== NOT_SUBSCRIBED_TAG && !t.startsWith(IMPORT_TAG_PREFIX));
  return { shown: kept.slice(0, ROW_TAG_LIMIT), more: Math.max(0, kept.length - ROW_TAG_LIMIT) };
}

/** A tag no other import has, e.g. `waggle-import-20261211t0930-k3f9` (pure with `rand`). */
export function importTag(now = new Date(), rand: () => number = Math.random): string {
  const stamp = now
    .toISOString()
    .slice(0, 16)
    .replace(/[-:]/g, "")
    .toLowerCase();
  const suffix = Math.floor(rand() * 36 ** 4)
    .toString(36)
    .padStart(4, "0");
  return `${IMPORT_TAG_PREFIX}${stamp}-${suffix}`;
}

/** A row's tags as sent to Zernio: its own, everyone's, the import's, and the consent tag. */
export function importRowTags(input: {
  rowTags: string[];
  extraTags: string[];
  consent: boolean;
  importTag: string;
}): string[] {
  return [
    ...new Set([
      ...input.rowTags,
      ...input.extraTags,
      ...(input.consent ? [] : [NOT_SUBSCRIBED_TAG]),
      input.importTag,
    ]),
  ];
}

/**
 * A contact's tags once its import is settled: without the import's tag, with "not-subscribed"
 * exactly when they didn't agree (so the form's words stay true for people already there too).
 */
export function settledTags(tags: string[], importTag: string, subscribed: boolean): string[] {
  const kept = tags.filter((t) => t !== importTag && t !== NOT_SUBSCRIBED_TAG);
  return subscribed ? kept : [...kept, NOT_SUBSCRIBED_TAG];
}

/** Every contact of the profile with `tag` (and, if given, that subscription state). */
export async function contactsWithTag(
  social: Pick<SocialProvider, "listContacts">,
  input: { profileId: string; tag: string; subscribed?: boolean; signal?: AbortSignal },
): Promise<Contact[]> {
  const found = new Map<string, Contact>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const { contacts, total } = await social.listContacts({
      profileId: input.profileId,
      tag: input.tag,
      ...(input.subscribed !== undefined ? { subscribed: input.subscribed } : {}),
      skip: page * PAGE_SIZE,
      signal: input.signal,
    });
    for (const c of contacts) {
      // Defensive: only what the filters asked for, whatever the list answers.
      if (!c.tags.includes(input.tag)) continue;
      if (input.subscribed !== undefined && c.subscribed !== input.subscribed) continue;
      found.set(c.id, c);
    }
    if (contacts.length < PAGE_SIZE || (page + 1) * PAGE_SIZE >= total) break;
  }
  return [...found.values()];
}

export interface SettleResult {
  updated: number;
  failed: number;
}

/**
 * Runs `update` for each contact, a few at a time. A 429 waits out Retry-After (capped) and tries
 * again; anything else counts as failed and the rest go on. Stops starting new ones past
 * `deadline` (epoch ms): those count as failed and keep their tag for the cleanup run.
 */
export async function updateEach(
  contacts: Contact[],
  update: (c: Contact) => Promise<void>,
  opts: { deadline?: number; now?: () => number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<SettleResult> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const result: SettleResult = { updated: 0, failed: 0 };
  let next = 0;
  const worker = async () => {
    while (next < contacts.length) {
      const c = contacts[next++];
      if (opts.deadline !== undefined && now() > opts.deadline) {
        result.failed += 1;
        continue;
      }
      for (let tryNo = 1; ; tryNo++) {
        try {
          await update(c);
          result.updated += 1;
          break;
        } catch (error) {
          const limited = error instanceof SocialProviderError && error.details.status === 429;
          if (!limited || tryNo >= MAX_TRIES) {
            result.failed += 1;
            break;
          }
          const wait = Math.min(error.details.retryAfterSeconds ?? 5, MAX_WAIT_SECONDS);
          await sleep(wait * 1000);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, contacts.length) }, worker));
  return result;
}

/**
 * After an import: everyone carrying its tag gets `isSubscribed` set to the owner's tick, and the
 * import's tag removed.
 */
export async function settleImportConsent(
  social: Pick<SocialProvider, "listContacts" | "updateContact">,
  input: {
    profileId: string;
    importTag: string;
    subscribed: boolean;
    deadline?: number;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<SettleResult & { found: number }> {
  const contacts = await contactsWithTag(social, {
    profileId: input.profileId,
    tag: input.importTag,
    signal: AbortSignal.timeout(20_000),
  });
  const result = await updateEach(
    contacts,
    (c) =>
      social.updateContact({
        id: c.id,
        subscribed: input.subscribed,
        tags: settledTags(c.tags, input.importTag, input.subscribed),
        signal: AbortSignal.timeout(15_000),
      }),
    { deadline: input.deadline, sleep: input.sleep },
  );
  return { found: contacts.length, ...result };
}

/**
 * Cleanup (one-off, safe to rerun): the profile's contacts tagged "not-subscribed" that are
 * still subscribed get `isSubscribed: false`. Tags are left as they are.
 */
export async function unsubscribeNotSubscribedTagged(
  social: Pick<SocialProvider, "listContacts" | "updateContact">,
  input: { profileId: string; apply: boolean; sleep?: (ms: number) => Promise<void> },
): Promise<SettleResult & { found: number }> {
  const contacts = await contactsWithTag(social, {
    profileId: input.profileId,
    tag: NOT_SUBSCRIBED_TAG,
    subscribed: true,
    signal: AbortSignal.timeout(20_000),
  });
  if (!input.apply) return { found: contacts.length, updated: 0, failed: 0 };
  const result = await updateEach(
    contacts,
    (c) =>
      social.updateContact({ id: c.id, subscribed: false, signal: AbortSignal.timeout(15_000) }),
    { sleep: input.sleep },
  );
  return { found: contacts.length, ...result };
}
