// "Connect your AI" (board screen 2, approved 30 Nov): per assistant, the drawn steps, where its
// connectors live, the phone note and how to open a chat with "Set up my Waggle". Every step and
// link was read on the vendors' own docs on 30 Nov 2026 (sources beside each). Pure, tested.

export const AI_KEYS = ["chatgpt", "claude", "grok"] as const;
export type AiKey = (typeof AI_KEYS)[number];

export const isAiKey = (v: unknown): v is AiKey =>
  typeof v === "string" && (AI_KEYS as readonly string[]).includes(v);

export const START_MESSAGE = "Set up my Waggle";

export interface AiAssistant {
  key: AiKey;
  label: string;
  /** The drawn steps; `{link}` is where Waggle's address goes (with Copy). */
  steps: string[];
  connectorsUrl: string;
  /** A line under the steps: plans and limits. */
  note: string | null;
  phone: string;
  /** Open a chat with "Set up my Waggle": a typed-in link only where the vendor documents one. */
  openChat: { href: string; label: string; typed: boolean; note: string };
  /** A second way in, e.g. the web app when the typed link opens the desktop app. */
  alsoOpen: { href: string; label: string } | null;
  /** How the assistant names itself when it connects (its OAuth client name). */
  matches: RegExp;
}

const q = encodeURIComponent(START_MESSAGE);

export const AI_ASSISTANTS: Record<AiKey, AiAssistant> = {
  // https://claude.com/docs/connectors/custom/add-unlisted (path, Free plan = 1 custom connector)
  // https://support.claude.com/en/articles/11176164 (mobile: add on web, then it works in the app)
  // https://support.claude.com/en/articles/14729294 (claude://claude.ai/new?q= prefills, doesn't send)
  claude: {
    key: "claude",
    label: "Claude",
    steps: [
      "In Claude: **Customize → Connectors → Add → Add custom connector**",
      "Name it Waggle and paste this link: {link}",
      "Tap **Add**, then **Connect**, then **Allow** on Waggle's screen",
    ],
    connectorsUrl: "https://claude.ai/customize/connectors",
    note: "Works on every Claude plan (Free allows one custom connector). On a Team or Enterprise plan, an owner adds it first.",
    phone:
      "On a phone: do this on claude.ai in a browser. Once added, it works in the Claude app too.",
    openChat: {
      href: `claude://claude.ai/new?q=${q}`,
      label: `Open Claude with “${START_MESSAGE}” ↗`,
      typed: true,
      note: "Opens the Claude app on your computer with the message typed. Using claude.ai? Copy it:",
    },
    alsoOpen: { href: "https://claude.ai/new", label: "Open claude.ai ↗" },
    matches: /claude|anthropic/i,
  },
  // https://help.openai.com/en/articles/12584461 (Plugins → + → Add custom MCP server; web only;
  // full use on Business and Enterprise/Edu, Pro read-only)
  // https://developers.openai.com/apps-sdk/deploy/submission (the ChatGPT directory)
  chatgpt: {
    key: "chatgpt",
    label: "ChatGPT",
    steps: [
      "In ChatGPT: **Plugins → + → Add custom MCP server**",
      "Name it Waggle and paste this link: {link}",
      "Choose **OAuth**, tick **I understand**, then **Create** and **Allow** on Waggle's screen",
    ],
    connectorsUrl: "https://chatgpt.com/plugins",
    note: "For now ChatGPT allows this on Business, Enterprise and Edu plans. Waggle is coming to the ChatGPT app directory: then it's just Add Waggle → Allow. Until then, “Can't connect your AI?” below works with any ChatGPT.",
    phone: "On a phone: ChatGPT only adds these on chatgpt.com, in a browser on a computer.",
    // No documented link that opens ChatGPT with a message typed (checked 30 Nov).
    openChat: {
      href: "https://chatgpt.com/",
      label: "Open ChatGPT ↗",
      typed: false,
      note: "Start a new chat and send:",
    },
    alsoOpen: null,
    matches: /chatgpt|openai/i,
  },
  // https://docs.x.ai/grok/connectors (grok.com/connectors → New Connector → Custom)
  // https://x.ai/news/grok-connectors (web, iOS, Android)
  grok: {
    key: "grok",
    label: "Grok",
    steps: [
      "Go to **grok.com/connectors**",
      "**New Connector → Custom**, then paste this link: {link}",
      "Sign in, then **Allow** on Waggle's screen",
    ],
    connectorsUrl: "https://grok.com/connectors",
    note: "On Grok Business or Enterprise, a team admin adds the connector first.",
    phone:
      "On a phone: easiest on grok.com in a browser. Once added, it works in the Grok app too.",
    // No documented link that opens Grok with a message typed (checked 30 Nov).
    openChat: {
      href: "https://grok.com/",
      label: "Open Grok ↗",
      typed: false,
      note: "Start a new chat and send:",
    },
    alsoOpen: null,
    matches: /grok|xai|x\.ai/i,
  },
};

/** Which assistant a connected AI is, from the name it gave when it connected. */
export function aiKeyOf(clientName: string | null | undefined): AiKey | null {
  const name = clientName ?? "";
  return AI_KEYS.find((k) => AI_ASSISTANTS[k].matches.test(name)) ?? null;
}

/** Waggle's address for AI assistants, from the app's own URL. */
export function mcpAddress(appUrl: string | undefined): string {
  return `${(appUrl ?? "").replace(/\/+$/, "")}/api/mcp`;
}

/** A step split into plain and bold parts ("**Add**") and the {link} slot. */
export type StepPart = { text: string; bold: boolean } | { link: true };

export function stepParts(step: string): StepPart[] {
  const out: StepPart[] = [];
  for (const [i, chunk] of step.split("{link}").entries()) {
    if (i > 0) out.push({ link: true });
    chunk.split("**").forEach((text, j) => {
      if (text) out.push({ text, bold: j % 2 === 1 });
    });
  }
  return out;
}
