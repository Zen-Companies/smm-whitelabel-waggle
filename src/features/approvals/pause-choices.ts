// "Pause all replies" → three choices (Teach redesign part 3, decision 11 of 10 Dec, the owner's
// idea): Everything / Only Waggle's replies (automations keep working) / Only automations (Waggle
// keeps replying). Unpausing works the same way, and the button says what's paused. Pure, tested.

export type PauseState = "none" | "replies" | "automations" | "everything";

export function pauseState(p: { replies: boolean; automations: boolean }): PauseState {
  if (p.replies && p.automations) return "everything";
  if (p.replies) return "replies";
  if (p.automations) return "automations";
  return "none";
}

/** One choice in the box: its words, and what is paused once it's picked. */
export interface PauseChoice {
  key: string;
  label: string;
  /** One quiet line under it. */
  hint: string;
  replies: boolean;
  automations: boolean;
}

/** The button: what to do when nothing is paused, else what's paused. */
export const PAUSE_BUTTON: Record<PauseState, string> = {
  none: "Pause all replies",
  replies: "Replies paused",
  automations: "Automations paused",
  everything: "Everything paused",
};

/**
 * Where the pause sits: Teach → Overview (the card), or the Automations page (board
 * "RAutomationsPage", 11 Dec: a small "Pause…" button, "Only automations" first).
 */
export type PausePlace = "teach" | "automations";

/** The Automations page's button while nothing is paused. */
export const PAUSE_BUTTON_SHORT = "Pause…";

/** The card's title and line. */
export const PAUSE_TEXT: Record<PauseState, { title: string; line: string }> = {
  none: {
    title: "Replies are on",
    line: "Pause everything at once if something looks wrong. Drafts still come to you.",
  },
  replies: {
    title: "Replies are paused",
    line: "Waggle's replies wait until you turn them back on. Automations keep working.",
  },
  automations: {
    title: "Automations are paused",
    line: "Automations don't answer anyone until you turn them back on. Waggle keeps replying.",
  },
  everything: {
    title: "Everything is paused",
    line: "Nothing is sent until you turn them back on. Replies you approve wait here.",
  },
};

/** The box's title. */
export const PAUSE_BOX_TITLE: Record<PauseState, string> = {
  none: "What should pause?",
  replies: "Replies are paused",
  automations: "Automations are paused",
  everything: "What should go back on?",
};

/**
 * Pure: the choices for the state now (each says what's paused after it). On the Automations
 * page the three choices run the other way, "Only automations" first; the same words.
 */
export function pauseChoices(state: PauseState, place: PausePlace = "teach"): PauseChoice[] {
  const choices = choicesFor(state);
  return place === "automations" && choices.length === 3 ? [...choices].reverse() : choices;
}

function choicesFor(state: PauseState): PauseChoice[] {
  switch (state) {
    case "none":
      return [
        {
          key: "everything",
          label: "Everything",
          hint: "Nothing is sent until you turn it back on.",
          replies: true,
          automations: true,
        },
        {
          key: "replies",
          label: "Only Waggle's replies",
          hint: "Automations keep working.",
          replies: true,
          automations: false,
        },
        {
          key: "automations",
          label: "Only automations",
          hint: "Waggle keeps replying.",
          replies: false,
          automations: true,
        },
      ];
    case "everything":
      return [
        {
          key: "everything",
          label: "Everything",
          hint: "Waggle's replies and automations.",
          replies: false,
          automations: false,
        },
        {
          key: "replies",
          label: "Only Waggle's replies",
          hint: "Automations stay paused.",
          replies: false,
          automations: true,
        },
        {
          key: "automations",
          label: "Only automations",
          hint: "Waggle's replies stay paused.",
          replies: true,
          automations: false,
        },
      ];
    case "replies":
      return [
        {
          key: "resume",
          label: "Turn replies back on",
          hint: "Waggle's replies go out again.",
          replies: false,
          automations: false,
        },
        {
          key: "also",
          label: "Pause automations too",
          hint: "Nothing is sent until you turn it back on.",
          replies: true,
          automations: true,
        },
      ];
    case "automations":
      return [
        {
          key: "resume",
          label: "Turn automations back on",
          hint: "The ones that were on go back on.",
          replies: false,
          automations: false,
        },
        {
          key: "also",
          label: "Pause Waggle's replies too",
          hint: "Nothing is sent until you turn it back on.",
          replies: true,
          automations: true,
        },
      ];
  }
}
