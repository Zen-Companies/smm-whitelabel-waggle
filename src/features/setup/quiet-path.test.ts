import { describe, expect, it } from "vitest";
import {
  answerInputSchema,
  choosePath,
  messagesOffShown,
  messagesUnknown,
  pathWaits,
  guessWant,
  nextQuestion,
  parseReadAnswers,
  postedLine,
  questionsOver,
  quietCopy,
  READ_QUESTIONS,
  RESULTS_WAIT_MS,
  resultsGate,
  marksRow,
  POSTING_PLATFORMS,
  quietStats,
  wantTag,
  withAnswer,
  withGuessedWant,
  type ReadAnswers,
} from "./quiet-path";

const at = new Date("2026-12-04T10:00:00Z");
const quietAccount = { postsFound: 2, messagesFound: 3, followers: null };

describe("the 3 questions", () => {
  it("are the board's, in order, with its chips", () => {
    expect(READ_QUESTIONS.map((q) => q.title)).toEqual([
      "What do you want most from your socials?",
      "How often do you post now?",
      "Who do you most want to reach?",
    ]);
    expect(READ_QUESTIONS[0].options.map((o) => o.label)).toEqual([
      "More people engaging with my posts",
      "More people knowing my brand",
      "Never missing a message",
    ]);
    expect(READ_QUESTIONS[1].options.map((o) => o.label)).toEqual([
      "Rarely",
      "About weekly",
      "Most days",
    ]);
    expect(READ_QUESTIONS[2].options.map((o) => o.label)).toEqual([
      "People who already know us",
      "New people nearby",
      "New people online",
    ]);
  });
});

describe("answerInputSchema", () => {
  it("takes a chip of the question, or Skip (null)", () => {
    expect(answerInputSchema.safeParse({ question: "want", value: "brand" }).success).toBe(true);
    expect(answerInputSchema.safeParse({ question: "often", value: null }).success).toBe(true);
  });
  it("refuses another question's chip, an unknown question or a missing value", () => {
    expect(answerInputSchema.safeParse({ question: "want", value: "nearby" }).success).toBe(false);
    expect(answerInputSchema.safeParse({ question: "mood", value: null }).success).toBe(false);
    expect(answerInputSchema.safeParse({ question: "reach" }).success).toBe(false);
  });
});

describe("saving answers", () => {
  it("a chip is answered, Skip is skipped, and the next question follows", () => {
    let a: ReadAnswers = {};
    expect(nextQuestion(a)).toBe("want");
    a = withAnswer(a, { question: "want", value: "engagement" }, at);
    expect(a.want).toEqual({ value: "engagement", state: "answered", at: at.toISOString() });
    expect(nextQuestion(a)).toBe("often");
    a = withAnswer(a, { question: "often", value: null }, at);
    expect(a.often?.state).toBe("skipped");
    expect(questionsOver(a)).toBe(false);
    a = withAnswer(a, { question: "reach", value: "online" }, at);
    expect(questionsOver(a)).toBe(true);
    expect(nextQuestion(a)).toBeNull();
  });
  it("reads what's saved, leaving out what doesn't fit", () => {
    expect(parseReadAnswers(null)).toEqual({});
    expect(parseReadAnswers([])).toEqual({});
    const parsed = parseReadAnswers({
      want: { value: "brand", state: "answered", at: "x" },
      often: { value: "sometimes", state: "answered", at: "x" },
      reach: { value: null, state: "skipped", at: "x" },
      extra: 1,
    });
    expect(parsed).toEqual({
      want: { value: "brand", state: "answered", at: "x" },
      reach: { value: null, state: "skipped", at: "x" },
    });
  });
});

describe("guessing what they want", () => {
  it("defaults to engagement", () => {
    expect(guessWant({ postsFound: null, messagesFound: 0, followers: null })).toBe("engagement");
    expect(guessWant(quietAccount)).toBe("engagement");
  });
  it("New people nearby tags brand (the board's brand row)", () => {
    expect(guessWant(quietAccount, "nearby")).toBe("brand");
  });
  it("a page that gets 5+ messages wants them answered", () => {
    expect(guessWant({ postsFound: 1, messagesFound: 5, followers: null })).toBe("replies");
  });
  it("a page few people follow wants to be known", () => {
    expect(guessWant({ postsFound: 6, messagesFound: 1, followers: 40 })).toBe("brand");
    expect(guessWant({ postsFound: 6, messagesFound: 1, followers: 400 })).toBe("engagement");
  });
  it("the tag is the answer when there is one, else the guess (marked guessed)", () => {
    const answered = withAnswer({}, { question: "want", value: "replies" }, at);
    expect(wantTag(answered, quietAccount)).toEqual({ tag: "replies", guessed: false });
    const skipped = withAnswer({}, { question: "want", value: null }, at);
    expect(wantTag(skipped, quietAccount)).toEqual({ tag: "engagement", guessed: true });
    expect(wantTag({}, quietAccount)).toEqual({ tag: "engagement", guessed: true });
  });
  it("saves the guess as guessed, never over an answer or an earlier guess", () => {
    const skipped = withAnswer({}, { question: "want", value: null }, at);
    expect(withGuessedWant(skipped, quietAccount, at)?.want).toEqual({
      value: "engagement",
      state: "guessed",
      at: at.toISOString(),
    });
    expect(withGuessedWant({}, quietAccount, at)?.want?.state).toBe("guessed");
    const answered = withAnswer({}, { question: "want", value: "brand" }, at);
    expect(withGuessedWant(answered, quietAccount, at)).toBeNull();
    const guessed = withGuessedWant({}, quietAccount, at)!;
    expect(withGuessedWant(guessed, quietAccount, at)).toBeNull();
    expect(wantTag(guessed, quietAccount)).toEqual({ tag: "engagement", guessed: true });
  });
});

describe("choosePath (the board's Which path table)", () => {
  const base = { postsFound: 2, readOk: true, want: null };
  it("5+ messages: busy, whatever they want", () => {
    expect(choosePath({ ...base, messages: 5 }).path).toBe("busy");
    expect(choosePath({ ...base, messages: 14, want: "brand" }).path).toBe("busy");
    expect(choosePath({ ...base, messages: 5, want: "replies" }).path).toBe("busy");
  });
  it("fewer than 5: quiet, whatever they want", () => {
    expect(choosePath({ ...base, messages: 4 }).path).toBe("quiet");
    expect(choosePath({ ...base, messages: 1, want: "brand" }).path).toBe("quiet");
    expect(choosePath({ ...base, messages: 3, want: "replies" }).path).toBe("quiet");
    expect(choosePath({ ...base, messages: 0, postsFound: 3 }).path).toBe("quiet");
  });
  it("nothing at all, or the read failed: new", () => {
    expect(choosePath({ ...base, messages: 0, postsFound: 0 }).path).toBe("new");
    expect(choosePath({ ...base, messages: 0, postsFound: null }).path).toBe("new");
    expect(choosePath({ ...base, messages: 9, readOk: false }).path).toBe("new");
    expect(choosePath({ ...base, messages: 2, readOk: false }).path).toBe("new");
  });
  it("the answer picks the words; none is engagement", () => {
    expect(choosePath({ ...base, messages: 1 }).tag).toBe("engagement");
    expect(choosePath({ ...base, messages: 1, want: "brand" }).tag).toBe("brand");
    expect(choosePath({ ...base, messages: 8, want: "replies" }).tag).toBe("replies");
  });
});

describe("resultsGate (when the results show)", () => {
  const started = "2026-12-04T10:00:00Z";
  const t = (ms: number) => Date.parse(started) + ms;
  const one = withAnswer({}, { question: "want", value: "brand" }, at);
  const all = withAnswer(
    withAnswer(one, { question: "often", value: null }, at),
    { question: "reach", value: "online" },
    at,
  );
  const gate = (o: Partial<Parameters<typeof resultsGate>[0]>) =>
    resultsGate({
      readDone: true,
      startedAt: started,
      now: t(10_000),
      answers: {},
      answering: false,
      ...o,
    });

  it("never before the read is done", () => {
    expect(gate({ readDone: false, answers: all, now: t(RESULTS_WAIT_MS * 3) })).toBe("reading");
    expect(gate({ readDone: false, answers: {}, now: t(RESULTS_WAIT_MS * 3) })).toBe("reading");
  });
  it("never while a chip answer is being saved", () => {
    expect(gate({ answering: true, answers: all })).toBe("ready");
    expect(gate({ answering: true, answers: {}, now: t(RESULTS_WAIT_MS * 2) })).toBe("ready");
    expect(gate({ answering: true, readDone: false, answers: all })).toBe("reading");
  });
  it("at once when all 3 are answered or skipped, even before 45 s", () => {
    expect(gate({ answers: all, now: t(5_000) })).toBe("results");
  });
  it("once the read is done, the ready line shows at once (before 45 s)", () => {
    expect(gate({ answers: {}, now: t(7_000) })).toBe("ready");
    expect(gate({ answers: one, now: t(7_000) })).toBe("ready");
  });
  it("an owner who tapped an answer is never moved on by itself", () => {
    expect(gate({ answers: one, now: t(RESULTS_WAIT_MS) })).toBe("ready");
    expect(gate({ answers: one, now: t(RESULTS_WAIT_MS * 10) })).toBe("ready");
    const skipped = withAnswer({}, { question: "want", value: null }, at);
    expect(gate({ answers: skipped, now: t(RESULTS_WAIT_MS * 10) })).toBe("ready");
  });
  it("touched nothing: moves on at 45 s after the read started (Waggle guesses)", () => {
    expect(gate({ answers: {}, now: t(RESULTS_WAIT_MS - 1) })).toBe("ready");
    expect(gate({ answers: {}, now: t(RESULTS_WAIT_MS) })).toBe("results");
  });
  it("no start time known: no wait for an owner who touched nothing", () => {
    expect(gate({ startedAt: null, answers: {} })).toBe("results");
    expect(gate({ startedAt: null, answers: one })).toBe("ready");
  });
});

describe("the quiet screen's words", () => {
  it("engagement, quiet (drawn)", () => {
    expect(quietCopy({ path: "quiet", tag: "engagement", brandName: "Sunnyside" })).toEqual({
      title: "Your page is quiet",
      line: "Get people talking again. Posts that ask something get comments, and comments get you seen.",
      helpTitle: "Waggle can help you get people talking",
      tailored: "Tailored for getting people talking",
    });
  });
  it("brand recognition uses the business name", () => {
    const c = quietCopy({ path: "quiet", tag: "brand", brandName: "Sunnyside" });
    expect(c.line).toBe(
      "Get Sunnyside known. Post every week so more people nearby see your name.",
    );
    expect(c.helpTitle).toBe("Waggle can help you get known");
  });
  it("replies: posts bring messages, and Waggle answers them", () => {
    expect(quietCopy({ path: "quiet", tag: "replies", brandName: null }).line).toBe(
      "Posts that ask something bring messages, and Waggle answers them.",
    );
  });
  it("a new page: Let's start your page", () => {
    const c = quietCopy({ path: "new", tag: "engagement", brandName: null });
    expect(c.title).toBe("Let’s start your page");
    expect(c.line.startsWith("Get people talking.")).toBe(true);
  });
  it("the posted line and the strip's summary", () => {
    expect(postedLine(2)).toBe("You posted 2 times in 30 days.");
    expect(postedLine(1)).toBe("You posted 1 time in 30 days.");
    expect(postedLine(0)).toBe("You didn’t post in the last 30 days.");
    expect(postedLine(null)).toBeNull();
    expect(quietStats({ postsFound: 2, messages: 3, waiting: 1 })).toEqual({
      stats: [
        { key: "posts", value: "2", label: "posts you made" },
        { key: "messages", value: "3", label: "comments, messages" },
        { key: "waiting", value: "1", label: "waiting" },
      ],
      accent: "posts",
    });
    const unknown = quietStats({ postsFound: null, messages: 1, waiting: 0 });
    expect(unknown.stats.map((x) => `${x.value} ${x.label}`)).toEqual([
      "1 comment or message",
      "0 waiting",
    ]);
    expect(unknown.accent).toBe("waiting");
  });
});

describe("the platforms on Waggle can help", () => {
  it("are every platform Waggle posts to today, Instagram and Facebook first", () => {
    expect(POSTING_PLATFORMS.slice(0, 2)).toEqual(["instagram", "facebook"]);
    expect(POSTING_PLATFORMS).toContain("tiktok");
    expect(POSTING_PLATFORMS).toContain("googlebusiness");
    expect(POSTING_PLATFORMS.length).toBeGreaterThan(4);
    // Not connectable for posts yet, or no feed.
    for (const p of ["twitter", "discord", "whatsapp", "reddit", "sms"]) {
      expect(POSTING_PLATFORMS).not.toContain(p);
    }
  });
  it("show as many as fit, then +N", () => {
    expect(marksRow(["a", "b", "c"], 5)).toEqual({ shown: ["a", "b", "c"], more: 0 });
    expect(marksRow(["a", "b", "c"], 2)).toEqual({ shown: ["a", "b"], more: 1 });
  });
});

describe("messages kept private (onboarding fix 4)", () => {
  const ig = {
    platform: "instagram",
    dmAccessMissing: true,
    commentsFound: 2,
    messagesFound: 0,
  };

  it("the messages are unknown while access is off and the owner hasn't chosen", () => {
    expect(messagesUnknown(ig)).toBe(true);
    expect(messagesUnknown({ ...ig, commentsOnly: true })).toBe(false);
    expect(messagesUnknown({ ...ig, dmAccessMissing: false })).toBe(false);
    // The same read reading them now.
    expect(messagesUnknown({ ...ig, dmAccessMissing: false, messagesRereading: true })).toBe(true);
    // Only Instagram's message access (the steps are Instagram's).
    expect(messagesUnknown({ ...ig, platform: "facebook" })).toBe(false);
  });

  it("the sort waits instead of calling a busy inbox quiet on comments alone", () => {
    expect(pathWaits({ messages: 2, messagesUnknown: true })).toBe(true);
    expect(pathWaits({ messages: 0, messagesUnknown: true })).toBe(true);
    // Busy on comments alone is safe.
    expect(pathWaits({ messages: 5, messagesUnknown: true })).toBe(false);
    expect(pathWaits({ messages: 2, messagesUnknown: false })).toBe(false);
  });

  it("shows We couldn't read your messages, not Your page is quiet", () => {
    expect(messagesOffShown(ig)).toBe(true);
    expect(messagesOffShown({ ...ig, commentsFound: 12 })).toBe(false);
    expect(messagesOffShown({ ...ig, commentsOnly: true })).toBe(false);
    // While the messages are being read, the reading screen shows instead.
    expect(messagesOffShown({ ...ig, dmAccessMissing: false, messagesRereading: true })).toBe(
      false,
    );
  });
});
