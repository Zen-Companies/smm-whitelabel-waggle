export { AutomationsView, isAutomationKind } from "./automations-view";
export { sendQuietLeadFollowUps } from "./quiet-leads-store";
export {
  asksFor,
  asksForMenu,
  menuAnswerFrom,
  oneAnswerKind,
  ownerAnswerFrom,
  suggestAutomations,
} from "./suggestions";
export type { AutomationSuggestion, ReadSignals, SuggestionsScreen } from "./suggestions";
export { nextPostWord, suggestionsDecided } from "./suggestions-store";
export { loadOnItsOwnWeek } from "./week-data";
export { onItsOwnRows } from "./week";
export { armPostWords } from "./post-word-store";
export {
  parsePostWord,
  POST_WORD_PLATFORMS,
  postWordMessage,
  suggestPostWord,
  type PostWord,
} from "./post-word";
// Part 2 (10 Dec): Testing shows the automations a customer comment would start (dry run).
export { automationsTriggeredBy } from "./chat-store";
export type { TriggeredAutomation } from "./chat-store";
