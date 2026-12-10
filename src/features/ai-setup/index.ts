// Set up with your AI (board "Set up with your AI", approved 30 Nov): the owner's own AI fills in
// business info, what they offer, answers and their voice through Waggle's AI-assistant
// connection (or a paste); all of it waits as "to check" until the owner confirms it.
export {
  anonymiseQuestion,
  nameParts,
  normalizeQuestion,
  QUESTION_MAX,
  REAL_QUESTIONS_MAX,
  realQuestions,
} from "./anonymise";
export type { RealQuestion } from "./anonymise";
export {
  AI_ASSISTANTS,
  AI_KEYS,
  aiKeyOf,
  isAiKey,
  mcpAddress,
  START_MESSAGE,
  stepParts,
} from "./assistants";
export type { AiAssistant, AiKey, StepPart } from "./assistants";
export {
  ANSWER_MAX,
  ANSWER_QUESTION_MAX,
  answerSchema,
  BUSINESS_FIELDS,
  businessInfoSchema,
  FIELD_LABEL,
  FIELD_MAX,
  isBusinessField,
  OFFER_ITEM_MAX,
  offerSchema,
  OFFERS_MAX,
  PRICE_MAX,
} from "./model";
export type { AnswerPair, BusinessField, BusinessInfo, SetupItem } from "./model";
export { PASTE_MAX, parsePaste, pastePrompt } from "./paste";
export type { ParsedSetup } from "./paste";
export { canConfirm, confirmLabel, pricesToTick, reviewGroups, reviewTitle } from "./review";
export type { ConfirmCheck, ReviewGroups } from "./review";
export { answeredQuestions, liveView, NEEDED_FIELDS, setupStatus } from "./status";
export type { LiveView, ReadState, SetupStatus, StatusFacts } from "./status";
export { aiSetupIsOpen, mergeLines } from "./rules";
export {
  aiSetupOpen,
  assistantsConnected,
  confirmItems,
  discardItem,
  editItem,
  loadLiveState,
  loadRealQuestions,
  loadSetupFacts,
  loadSetupStatus,
  loadToCheck,
  saveVoiceProfile,
  SETUP_ITEMS_MAX,
  SetupItemsFullError,
  stageAnswer,
  stageBusinessInfo,
  stagePaste,
  stageVoice,
} from "./store";
export type { ConfirmResult, LiveState, SetupFacts, Writer } from "./store";
