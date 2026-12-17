export { AutomationsView, isAutomationKind } from "./automations-view";
export { sendQuietLeadFollowUps } from "./quiet-leads-store";
export {
  asksFor,
  asksForMenu,
  menuAnswerFrom,
  oneAnswerKind,
  ownerAnswerFrom,
  suggestAutomations,
  suggestionsDecisionSchema,
} from "./suggestions";
export { decideSuggestionsAction } from "./suggestion-actions";
export type { AutomationSuggestion, ReadSignals, SuggestionsScreen } from "./suggestions";
export { nextPostWord, suggestionsDecided } from "./suggestions-store";
export { loadAutomationsWeek } from "./week-data";
// Its own page (11 Dec): "Automations · 5 on" on Teach → Overview and in the avatar menu.
export { loadAutomationsOn } from "./count-data";
export { automationsOnAction } from "./count-actions";
export { onCountLabel } from "./cards";
export { AUTOMATIONS_WEEK_TITLE, automationsWeekRows } from "./week";
export { AutomationsWeek } from "./week-section";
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
