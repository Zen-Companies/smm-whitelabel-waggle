// The automations feature's client-safe API: what Client Components may import (index.ts also
// exports server-only code).
export { decideSuggestionsAction, type SuggestionsResult } from "./suggestion-actions";
export type { AutomationSuggestion, SuggestionsScreen } from "./suggestions";
export { suggestPostWord, postWordMessage, POST_WORD_LINE, POST_WORD_PLATFORMS } from "./post-word";
