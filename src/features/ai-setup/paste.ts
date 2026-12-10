import {
  examplesOf,
  VOICE_EXAMPLES_MAX,
  VOICE_TONE_MAX,
  voiceProfileSchema,
  type VoiceExample,
} from "@/lib/voice/profile";
import {
  ANSWER_MAX,
  ANSWER_QUESTION_MAX,
  ANSWERS_MAX,
  FIELD_MAX,
  OFFER_ITEM_MAX,
  OFFERS_MAX,
  PRICE_MAX,
  type AnswerPair,
  type BusinessField,
  type Offer,
} from "./model";

// "Can't connect your AI?" (approved 30 Nov): a prompt the owner copies into any AI, and a paste
// box that reads the answer back WITHOUT any AI call. The format is fixed but the parser is
// tolerant: markdown, bullets, numbering, code fences, bold, different separators, a JSON block,
// missing sections. Pure, tested.

export const PASTE_MAX = 30_000;
/**
 * One line is read up to here (staging QA, 10 Dec): the line patterns backtrack on a very long
 * line; no field, offer or answer line is longer.
 */
export const PASTE_LINE_MAX = 2_000;

/** The prompt the owner copies (the questions are the customers' real ones, anonymised). */
export function pastePrompt(input: { businessName: string | null; questions: readonly string[] }) {
  const qs = input.questions.length
    ? [
        "",
        "Then answer these questions my customers actually asked (keep each question exactly as written):",
        ...input.questions.map((q) => `- ${q}`),
      ]
    : [];
  return [
    `You're helping me set up Waggle, the assistant that answers my customers' messages${input.businessName ? ` for ${input.businessName}` : ""}.`,
    "Using what you know about my business, write the details below. Ask me anything you don't know before you answer. Never guess a price, opening time or promise: leave it out instead.",
    ...qs,
    "",
    "Reply in exactly this format, so Waggle can read it:",
    "",
    "BUSINESS",
    "Name: ",
    "Type: ",
    "Address: ",
    "Hours: ",
    "Area: ",
    "Contact: ",
    "",
    "WHAT WE OFFER",
    "- Item | price (leave the price empty if you're not sure)",
    "",
    "VOICE",
    "Tone: how I write to customers, in one line",
    "Example: a customer's question => my reply, in my style (3 to 5 of these)",
    "",
    "ANSWERS",
    "Q: a question customers ask",
    "A: my answer",
  ].join("\n");
}

export interface ParsedSetup {
  business: Partial<Record<BusinessField, string>>;
  offers: Offer[];
  voice: { tone: string; examples: VoiceExample[] } | null;
  answers: AnswerPair[];
  /** Nothing usable was found. */
  empty: boolean;
}

/** The template's own example lines, never read as content. */
const TEMPLATE = new Set(
  [
    "Item | price (leave the price empty if you're not sure)",
    "Tone: how I write to customers, in one line",
    "Example: a customer's question => my reply, in my style (3 to 5 of these)",
    "Q: a question customers ask",
    "A: my answer",
  ].map((l) => l.toLowerCase()),
);

type Section = "business" | "offers" | "voice" | "answers" | null;

const HEADINGS: [RegExp, Section][] = [
  [/^(?:business(?: info(?:rmation)?| details)?|about (?:the )?business|details)$/, "business"],
  [
    /^(?:what we offer|what you offer|offers?|offerings?|products?(?: (?:and|&) services)?|services?(?: (?:and|&) products)?|menu|prices?|price list)$/,
    "offers",
  ],
  [/^(?:voice|your voice|tone(?: of voice)?|style|how i write|writing style)$/, "voice"],
  [/^(?:answers?|faqs?|questions?(?: (?:and|&) answers)?|q ?& ?a|q and a)$/, "answers"],
];

const FIELD_KEYS: [RegExp, BusinessField][] = [
  [/^(?:business )?name$/, "name"],
  [/^(?:type|kind|category|business type|type of business|industry)$/, "type"],
  [/^(?:address|location|where|find us)$/, "address"],
  [/^(?:hours|opening hours|open(?:ing)? times?|open|schedule|trading hours)$/, "hours"],
  [/^(?:area|areas?(?: served| covered)?|service area|area you cover|delivery area)$/, "area"],
  [/^(?:contact|phone|email|website|contact details|contact info)$/, "contact"],
];

/** Markdown and list noise off a line: "## **Hours:**" → "Hours:". */
function clean(line: string): string {
  return line
    .replace(/^\s*(?:#{1,6}\s*|>\s*)/, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*(?:[-*•·▪◦–—]|\d{1,2}[.)])\s+/, "")
    .trim();
}

const headingOf = (line: string): Section | undefined => {
  const h = clean(line)
    .replace(/[:：]\s*$/, "")
    .toLowerCase()
    .trim();
  return HEADINGS.find(([re]) => re.test(h))?.[1];
};

/** "Key: value" with a colon, dash or equals. */
function keyValue(line: string): [string, string] | null {
  const m = clean(line).match(/^([A-Za-z][A-Za-z /&'-]{0,30}?)\s*[:：=]\s*(.*)$/);
  return m ? [m[1].trim().toLowerCase(), m[2].trim()] : null;
}

const PRICE =
  /^(?:from\s+|about\s+|approx\.?\s+)?(?:[$€£₱¥]|php|usd|aud|nzd|cad|eur|gbp|rs\.?)\s?\d[\d,]*(?:\.\d{1,2})?(?:\s?(?:[-–]|to)\s?(?:[$€£₱¥])?\d[\d,]*(?:\.\d{1,2})?)?(?:\s*(?:each|ea|per \w+|\/\s?\w+|a \w+|pp|pax))?$|^\d[\d,]*(?:\.\d{1,2})?\s?(?:pesos?|php|dollars?|usd|aud|eur|gbp)(?:\s*(?:each|per \w+|\/\s?\w+))?$|^\d+\.\d{2}$|^free$/i;

const cap = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
const blank = (s: string) => !s || /^(?:n\/?a|none|unknown|not sure|-|—|tbc|\?+)$/i.test(s.trim());

/** "Flat white | $4.50", "Flat white - $4.50", "Flat white: $4.50", "Flat white ($4.50)". */
function parseOffer(line: string): Offer | null {
  const l = clean(line);
  if (!l || headingOf(l) !== undefined) return null;
  let item = l;
  let price: string | null = null;
  const paren = l.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  const parts = l.split(/\s*(?:\||\t|\s[-–—]\s|:\s|\s…+\s|\.{3,})\s*/);
  if (parts.length >= 2) {
    const last = parts[parts.length - 1].trim();
    if (PRICE.test(last)) {
      price = last;
      item = parts.slice(0, -1).join(" - ");
    } else if (blank(last) || /^price$/i.test(last)) {
      item = parts.slice(0, -1).join(" - ");
    }
  } else if (paren && PRICE.test(paren[2].trim())) {
    item = paren[1];
    price = paren[2].trim();
  } else {
    // "Flat white $4.50": a price at the end after a space.
    const tail = l.match(/^(.*\S)\s+((?:from\s+)?(?:[$€£₱]|php\s?)\d[\d,]*(?:\.\d{1,2})?)$/i);
    if (tail) {
      item = tail[1];
      price = tail[2];
    }
  }
  item = item.replace(/[|:\-–—\s]+$/, "").trim();
  if (!item || item.length < 2 || /^(?:item|product|service)s?$/i.test(item)) return null;
  return { item: cap(item, OFFER_ITEM_MAX), price: price ? cap(price, PRICE_MAX) : null };
}

/** "Do you have parking? => Yes!", "Q: … / A: …", "“…” → “…”". */
function parseExample(text: string): VoiceExample | null {
  const m = text.match(/^(.*?)\s*(?:=>|->|→|—>|=|\|)\s*(.+)$/);
  if (!m) return null;
  const unquote = (s: string) => s.replace(/^["“”'‘’]+|["“”'‘’]+$/g, "").trim();
  const question = unquote(m[1].replace(/^(?:customer|q(?:uestion)?)\s*[:：]\s*/i, ""));
  const reply = unquote(m[2].replace(/^(?:me|owner|reply|a(?:nswer)?)\s*[:：]\s*/i, ""));
  return question && reply ? { question, reply } : null;
}

function fromJson(text: string): ParsedSetup | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const o = data as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const biz = (o.business && typeof o.business === "object" ? o.business : o) as Record<
    string,
    unknown
  >;
  const business: ParsedSetup["business"] = {};
  for (const [k, v] of Object.entries(biz)) {
    const field = FIELD_KEYS.find(([re]) => re.test(k.toLowerCase()))?.[1];
    if (field && str(v) && !blank(str(v))) business[field] = cap(str(v), FIELD_MAX[field]);
  }
  const offersRaw = o.offers ?? o.what_we_offer ?? o.products ?? o.services ?? o.menu;
  const offers = Array.isArray(offersRaw)
    ? offersRaw.flatMap((x): Offer[] => {
        if (typeof x === "string") return parseOffer(x) ? [parseOffer(x)!] : [];
        if (!x || typeof x !== "object") return [];
        const r = x as Record<string, unknown>;
        const item = str(r.item ?? r.name ?? r.product ?? r.service);
        const price = str(r.price);
        return item
          ? [
              {
                item: cap(item, OFFER_ITEM_MAX),
                price: price && !blank(price) ? cap(price, PRICE_MAX) : null,
              },
            ]
          : [];
      })
    : [];
  const v = (o.voice && typeof o.voice === "object" ? o.voice : null) as Record<
    string,
    unknown
  > | null;
  const tone = str(v?.tone ?? o.tone);
  const exRaw = Array.isArray(v?.examples) ? (v!.examples as unknown[]) : [];
  const examples = examplesOf(
    exRaw.map((e) =>
      e && typeof e === "object"
        ? {
            question: str(
              (e as Record<string, unknown>).question ?? (e as Record<string, unknown>).customer,
            ),
            reply: str(
              (e as Record<string, unknown>).reply ?? (e as Record<string, unknown>).answer,
            ),
          }
        : typeof e === "string"
          ? parseExample(e)
          : null,
    ),
  );
  const ansRaw = Array.isArray(o.answers) ? o.answers : Array.isArray(o.faqs) ? o.faqs : [];
  const answers = (ansRaw as unknown[]).flatMap((a): AnswerPair[] => {
    if (!a || typeof a !== "object") return [];
    const r = a as Record<string, unknown>;
    const question = str(r.question ?? r.q);
    const answer = str(r.answer ?? r.a);
    return question && answer
      ? [{ question: cap(question, ANSWER_QUESTION_MAX), answer: cap(answer, ANSWER_MAX) }]
      : [];
  });
  return finish({
    business,
    offers,
    voice: tone ? { tone: cap(tone, VOICE_TONE_MAX), examples } : null,
    answers,
  });
}

function finish(p: Omit<ParsedSetup, "empty">): ParsedSetup {
  const seenOffer = new Set<string>();
  const offers = p.offers
    .filter((o) => {
      const k = o.item.toLowerCase();
      if (seenOffer.has(k)) return false;
      seenOffer.add(k);
      return true;
    })
    .slice(0, OFFERS_MAX);
  const seenQ = new Set<string>();
  const answers = p.answers
    .filter((a) => {
      const k = a.question.toLowerCase();
      if (seenQ.has(k)) return false;
      seenQ.add(k);
      return true;
    })
    .slice(0, ANSWERS_MAX);
  // A voice needs its tone and 3 to 5 example replies, as Teach Waggle's Your voice and save_voice
  // ask (staging QA, 10 Dec): a pasted one with fewer is left out, not staged.
  const pastedVoice = voiceProfileSchema.safeParse(
    p.voice
      ? { tone: p.voice.tone, examples: p.voice.examples.slice(0, VOICE_EXAMPLES_MAX) }
      : null,
  );
  const voice = pastedVoice.success ? pastedVoice.data : null;
  const empty = Object.keys(p.business).length === 0 && !offers.length && !voice && !answers.length;
  return { business: p.business, offers, voice, answers, empty };
}

/** Reads a pasted answer. Never throws; whatever it can't read is left out. */
export function parsePaste(raw: string): ParsedSetup {
  const text = raw.slice(0, PASTE_MAX).replace(/\r\n?/g, "\n");
  if (/^\s*(?:```(?:json)?\s*)?\{/.test(text)) {
    const json = fromJson(text);
    if (json && !json.empty) return json;
  }
  const lines = text
    .split("\n")
    .map((l) => l.replace(/ /g, " ").slice(0, PASTE_LINE_MAX))
    .filter((l) => !/^\s*[-=*_]{3,}\s*$/.test(l) && !TEMPLATE.has(clean(l).toLowerCase()));

  const business: ParsedSetup["business"] = {};
  const offers: Offer[] = [];
  const answers: AnswerPair[] = [];
  let tone = "";
  const examples: VoiceExample[] = [];
  let section: Section = null;
  let q: string | null = null;
  let a: string[] = [];

  const flushAnswer = () => {
    if (q && a.length) {
      const answer = a.join(" ").trim();
      if (answer && !blank(answer)) {
        answers.push({ question: cap(q, ANSWER_QUESTION_MAX), answer: cap(answer, ANSWER_MAX) });
      }
    }
    q = null;
    a = [];
  };

  for (const rawLine of lines) {
    // A code fence or a blank line ends an answer; a fence also ends the section (chatter after).
    if (/^\s*```/.test(rawLine)) {
      flushAnswer();
      section = null;
      continue;
    }
    const line = clean(rawLine);
    if (!line) {
      if (q && a.length) flushAnswer();
      continue;
    }
    const heading = headingOf(line);
    if (heading !== undefined) {
      flushAnswer();
      section = heading;
      continue;
    }
    const kv = keyValue(rawLine);
    // A "Hours: …" line counts wherever it is (some AIs skip the BUSINESS heading).
    const field = kv && FIELD_KEYS.find(([re]) => re.test(kv[0]))?.[1];
    if (field && section !== "answers" && (section !== "offers" || field !== "name")) {
      if (!blank(kv[1])) business[field] = cap(kv[1], FIELD_MAX[field]);
      continue;
    }
    if (section === "voice" || (kv && /^(?:tone|voice|style|example(?: \d+)?)$/.test(kv[0]))) {
      if (kv && /^(?:tone|voice|style)$/.test(kv[0])) {
        if (!blank(kv[1])) tone = cap(kv[1], VOICE_TONE_MAX);
        if (section !== "voice") section = "voice";
        continue;
      }
      const ex = parseExample(kv && /^example/.test(kv[0]) ? kv[1] : line);
      if (ex) examples.push(ex);
      else if (!tone && section === "voice") tone = cap(line, VOICE_TONE_MAX);
      continue;
    }
    if (section === "offers") {
      const o = parseOffer(rawLine);
      if (o) offers.push(o);
      continue;
    }
    // Answers: "Q: …" / "A: …", "Question: …", or a line ending in "?" then its answer.
    const qm = line.match(/^(?:q(?:uestion)?\s*\d*\s*[:：.)]|q\d+[:.)]?)\s*(.+)$/i);
    const am = line.match(/^(?:a(?:nswer)?\s*\d*\s*[:：.)])\s*(.+)$/i);
    if (qm) {
      flushAnswer();
      q = qm[1].trim();
      section = "answers";
      continue;
    }
    if (am && q) {
      a.push(am[1].trim());
      continue;
    }
    if (section === "answers") {
      if (/\?\s*$/.test(line) && (!q || a.length)) {
        flushAnswer();
        q = line;
      } else if (q) {
        // "Do you deliver? Yes, within 5 km." on one line.
        a.push(line);
      } else {
        const one = line.match(/^(.+?\?)\s+(.+)$/);
        if (one) {
          q = one[1];
          a.push(one[2]);
          flushAnswer();
        }
      }
    }
  }
  flushAnswer();
  return finish({
    business,
    offers,
    voice: tone ? { tone, examples: examplesOf(examples) } : null,
    answers,
  });
}
