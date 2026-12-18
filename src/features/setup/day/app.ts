import "server-only";

// Your day with Waggle for the phone app's endpoint (features/mobile). Server code outside setup
// uses index.ts. Named one by one, so a new action isn't the app's by accident.

export {
  addAiAnswer,
  addFiles,
  addTyped,
  askInDay,
  dayConnectTapped,
  dayShown,
  emailDay,
  filesUploaded,
  fixFinding,
  loadDay,
  removeThing,
  savePost,
  sendLine,
  settle,
  startDay,
  teachLine,
  writeDayLine,
} from "./actions";
export {
  aiAnswerSchema,
  askSchema,
  dayPostSchema,
  filesSchema,
  fixSchema,
  settleSchema,
  shownSchema,
  teachSchema,
  typedSchema,
  weekdaySchema,
} from "./inputs";
export { loadDayPage } from "./page-data";
export { copyDayPhoto } from "./post-actions";
