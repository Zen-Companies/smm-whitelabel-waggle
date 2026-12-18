import "server-only";

// Setup for the phone app's endpoint (features/mobile): what its screens show, as plain data, and
// the Server Actions behind them, with what each takes. The website uses index.ts. Named one by one:
// setup's files also export what the app must not reach (connectFirstAccount).

export {
  answerStepSchema,
  chatAnswerSchema,
  chatFactSchema,
  chatHoursSchema,
  confirmItemsSchema,
  editItemSchema,
  entryIdSchema,
  factAnswerSchema,
  finishSetupSchema,
  firstPostSchema,
  itemIdSchema,
  itemIdsSchema,
  knownFactSchema,
  pagePhotoSchema,
  pastedSchema,
  pickPathSchema,
  postFactSchema,
  postIdeasSchema,
  replyPairsSchema,
  savedPostIdSchema,
  savedPostSchema,
  sendAnswerSchema,
  sentPostSchema,
  setupScreenSchema,
  skippedFactSchema,
  typedInputSchema,
  waitingAnswerSchema,
  writePostSchema,
} from "./action-inputs";
export {
  answerWaitingMessage,
  finishFreeSetup,
  finishFromAnswers,
  finishSetup,
  goToSetupScreen,
  saveSetupScreen,
  sendFinishLinkFromConnect,
  sendSetupReplies,
  setUpWithAiAnyway,
  skipSetupAnswers,
  skipWaitingMessages,
} from "./actions";
export {
  chooseTeachWay,
  confirmAiSetup,
  editSetupItem,
  pasteSetup,
  removeSetupItem,
  saveVoice,
} from "./ai-actions";
export {
  checkReply,
  recordAnswerStep,
  saveKnownFact,
  sendAnswer,
  teachAnswer,
  teachFactAnswer,
  undoAnswer,
  writeAgainAnswer,
  writeAnswer,
} from "./answer-actions";
export {
  askMeInstead,
  saveChatAnswer,
  saveChatFact,
  saveChatHours,
  saveChatLog,
  skipIntoChat,
  typeToWaggle,
} from "./chat-actions";
export { chatLogSchema } from "./chat-log";
export { loadConnectScreen } from "./connect-screen";
export { loadArrived } from "./connected-data";
export { loadDmsAnswer } from "./dms-answer-data";
export { leaveOnboarding } from "./exit-actions";
export { makeFirstBrand } from "./first-brand";
export {
  copyPagePhotoAction,
  firstPostIdeasAction,
  firstPostStatus,
  loadPagePhotos,
  postFirstPost,
  saveFirstPostFact,
  skipFirstPostFact,
  writeFirstPostAction,
} from "./first-post-actions";
export { loadFirstPost } from "./first-post-page-data";
export { loadEngagementHome } from "./free-home";
export { loadFreeToday, showsFreeToday } from "./free-today-data";
export { followUpLine, followUpTitle, welcomeBack } from "./free-today-words";
export { carryOnWithCommentsAction, checkMessagesAgainAction } from "./messages-access-actions";
export { loadMissedAnswer, loadMissedReturn } from "./missed-data";
export { loadNewPlatform } from "./new-platform-data";
export { loadNextAccount } from "./next-account-data";
export {
  postSavedPost,
  savedPostStatus,
  scheduleNextPostsNow,
  writeNextPostsAction,
} from "./next-posts-actions";
export { loadNextPostsScreen } from "./next-posts-data";
export { answerInputSchema } from "./quiet-path";
export { readAgainAction } from "./read-again-actions";
export { saveReadAnswerAction, settleReadAnswersAction } from "./read-answer-actions";
export { loadConnecting, loadReadingProgress } from "./reading-data";
export { loadScheduled } from "./scheduled-data";
export { loadSetupStrip } from "./setup-data";
export { loadSetupScreen } from "./setup-screen";
export { clearStartPathAction, pickStartPathAction } from "./start-path-actions";
