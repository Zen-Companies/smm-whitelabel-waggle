// Customer questions for the owner's AI (Set up with your AI, decided 30 Nov): short, anonymised
// questions ("Do you have parking?"), never raw message text. Names, @handles, phone numbers,
// emails, links, street addresses, order and account numbers and health details are removed;
// what's left must still read as a short question, else it's dropped. Pure, tested.

export const QUESTION_MAX = 120;
/** At most this many real questions go to the AI. */
export const REAL_QUESTIONS_MAX = 15;

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;
const URL =
  /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|net|org|io|co|ph|au|uk|ca|nz|me|app|shop|store)(?:\/\S*)?\b/gi;
const HANDLE = /(?:^|[\s(])@[\w.]{2,}/g;
// 7+ digits with optional separators and a leading +: phone numbers.
const PHONE = /\+?\d[\d\s().-]{5,}\d/g;
// Long numbers on their own: order, booking, account and card numbers.
const LONG_NUMBER = /#?\b\d{5,}\b/g;
const ORDER_REF =
  /\b(order|booking|ref(?:erence)?|invoice|account|acct|ticket)\s*(?:no\.?|number|#)?\s*[:#]?\s*(?=[A-Z0-9-]*\d)[A-Z0-9-]{3,}/gi;
const STREET_SUFFIX =
  "st|street|ave|avenue|rd|road|blvd|boulevard|ln|lane|dr|drive|way|ct|court|pl|place|cres|crescent|hwy|highway|pde|parade|tce|terrace";
// "12 Harbour St", "Unit 4/18 King Street", "Lot 3 Block 2".
const STREET = new RegExp(
  `\\b(?:unit|apt|apartment|suite|lot|block|blk)?\\s*\\d+[a-z]?(?:\\s*[/-]\\s*\\d+[a-z]?)?\\s+(?:[A-Za-z]+\\s+){1,3}(?:${STREET_SUFFIX})\\b\\.?`,
  "gi",
);
const UNIT = /\b(?:unit|apt|apartment|suite|lot|block|blk)\s*#?\s*\d+[a-z]?\b/gi;
// "my name is Maria", "I'm Maria Lopez", "this is Jo": the name goes, the rest stays.
const SELF_NAME =
  /\b(?:[Mm]y name is|[Mm]y name's|I am|I'm|I’m|Im|[Tt]his is)\s+([A-Z][a-z'’-]+)(?:\s+[A-Z][a-z'’-]+)?/g;
// "my daughter Sophie", "for my friend Ana": the relation stays, the name goes.
const RELATION_NAME =
  /\b(daughter|son|wife|husband|friend|mom|mum|mother|dad|father|sister|brother|partner|boyfriend|girlfriend|kid|kids|baby|grandma|grandpa|aunt|uncle|cousin|boss)\s+([A-Z][a-z'’-]+)(?:\s+[A-Z][a-z'’-]+)?/g;
// "Hi Maria," "Hello po Ana!" at the start.
const GREETING =
  /^(?:hi|hello|hey|hiya|good (?:morning|afternoon|evening)|greetings|yo|dear)\b[^,.!?]*[,.!?-]*\s*/i;
// Health and other details nobody should pass on, even without a name.
const SENSITIVE =
  /\b(?:pregnan\w*|diagnos\w*|cancer|hiv|std|depress\w*|anxiety|medication|prescription|surgery|miscarriage|chemo\w*|diabet\w*|disabilit\w*|divorce|lawsuit|arrest\w*|password|pin code|credit card|card number|ssn|social security)\b/i;

/** Words that start with a capital and are not names (kept). */
const NOT_NAMES = new Set(
  [
    "I",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
    "Christmas",
    "Easter",
  ].map((w) => w.toLowerCase()),
);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Each known person's name parts (2+ letters), e.g. the senders' display names. */
export function nameParts(names: readonly (string | null | undefined)[]): string[] {
  const parts = new Set<string>();
  for (const n of names) {
    for (const p of (n ?? "").split(/[\s_.,@|/()-]+/)) {
      const w = p.replace(/[^\p{L}'’]/gu, "");
      if (w.length >= 2 && !NOT_NAMES.has(w.toLowerCase())) parts.add(w);
    }
  }
  return [...parts];
}

/** The sentence that asks something: the first with a "?", else a short whole message. */
function questionSentence(text: string): string | null {
  const flat = text.replace(/\s+/g, " ").trim();
  const sentences = flat.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim());
  const asked = sentences.find((s) => s.includes("?"));
  if (asked) return asked.slice(0, asked.lastIndexOf("?") + 1);
  return flat.length <= QUESTION_MAX ? flat : null;
}

function tidy(s: string): string {
  return s
    .replace(/\s+([,.!?])/g, "$1")
    .replace(/([,.!?])\1+/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/^[\s,.:;!-]+/, "")
    .replace(/\s{2,}/g, " ")
    .replace(/,\s*\?/g, "?")
    .trim();
}

/**
 * A short anonymised question from a customer's message or a grouped question, or null when
 * nothing safe and useful is left. `names`: people's names known for the message (its sender).
 */
export function anonymiseQuestion(
  text: string,
  opts: { names?: readonly (string | null | undefined)[] } = {},
): string | null {
  if (!text || SENSITIVE.test(text)) return null;
  let q = questionSentence(text);
  if (!q) return null;

  q = q
    .replace(EMAIL, " ")
    .replace(URL, " ")
    .replace(HANDLE, " ")
    .replace(ORDER_REF, "$1 ")
    .replace(STREET, " ")
    .replace(UNIT, " ")
    .replace(PHONE, " ")
    .replace(LONG_NUMBER, " ");
  q = q.replace(GREETING, "");
  q = q.replace(SELF_NAME, (m: string) =>
    m.replace(/\s+[A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?$/, ""),
  );
  q = q.replace(RELATION_NAME, "$1");
  for (const part of nameParts(opts.names ?? [])) {
    q = q.replace(new RegExp(`(^|[^\\p{L}])${escape(part)}(?=$|[^\\p{L}])`, "giu"), "$1");
  }
  // Left-over "Hi," and trailing thanks ("..., thanks Maria?").
  q = q.replace(GREETING, "");
  q = tidy(q);

  // Anything still looking like contact details or a number nobody should see: drop it.
  if (/@|\d{5,}|https?:/i.test(q) || SENSITIVE.test(q)) return null;
  const words = q.match(/\p{L}{2,}/gu) ?? [];
  if (words.length < 2) return null;
  if (q.length > QUESTION_MAX) {
    const cut = q.slice(0, QUESTION_MAX - 1);
    const at = cut.lastIndexOf(" ");
    q = `${(at > QUESTION_MAX * 0.6 ? cut.slice(0, at) : cut).replace(/[,\s]+$/, "")}?`;
  }
  q = q.charAt(0).toUpperCase() + q.slice(1);
  if (!/[?]$/.test(q)) q = `${q.replace(/[.!]+$/, "")}?`;
  return q;
}

/** "Do you have parking?" and "do you have parking" are the same question. */
export function normalizeQuestion(q: string): string {
  return q
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export interface RealQuestion {
  question: string;
  /** How many customers asked it (1 for a single message). */
  asked: number;
}

/**
 * The questions for the AI: grouped questions first (most asked), then single messages, each
 * anonymised, without repeats, at most REAL_QUESTIONS_MAX.
 */
export function realQuestions(
  grouped: readonly { question: string; count: number; about?: string | null }[],
  messages: readonly { text: string; authorName?: string | null }[],
  max = REAL_QUESTIONS_MAX,
): RealQuestion[] {
  const out: RealQuestion[] = [];
  const seen = new Set<string>();
  const push = (q: string | null, asked: number) => {
    if (!q || out.length >= max) return;
    const key = normalizeQuestion(q);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ question: q, asked });
  };
  for (const g of [...grouped].sort((a, b) => b.count - a.count)) {
    push(anonymiseQuestion(g.question), Math.max(1, g.count));
  }
  for (const m of messages) push(anonymiseQuestion(m.text, { names: [m.authorName] }), 1);
  return out;
}
