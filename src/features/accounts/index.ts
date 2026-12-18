export { AccountBanner } from "./account-banner";
export { FirstConnectTag } from "./first-connect-tag";
export { AccountsCard, ConnectedCount } from "./accounts-card";
export { connectAccount } from "./actions";
export { CONNECT_AFTER_COOKIE, ConnectAfterPlan, connectAfterPlatform } from "./connect-after-plan";
export { NotConnectedYet } from "./not-connected";
export { ConnectResult } from "./connect-result";
export { ConnectTrace } from "./connect-trace-beacon";
export {
  alertUnfinishedConnects,
  markConnectConnected,
  recordConnectReturn,
  recordConnectStart,
  sweepAbandonedConnects,
} from "./connect-trace-store";
export { connectBanner, connectionLabel } from "./connect-banner";
export {
  connectErrorHref,
  connectOrigin,
  DEFAULT_RETURN,
  firstConnectHref,
  safeReturnPath,
} from "./connect-return";
export type { ConnectBanner } from "./connect-banner";
// Connecting from the phone app (18 Dec), and its way back from a platform's sign-in.
export { appReturnLink, connectErrorSchema } from "./connect-app-return";
export { connectableHere, notInApp } from "./connect-in-app";
export { startConnect, type StartConnect } from "./start-connect";
export { checkTelegram, startTelegram } from "./actions";
export { telegramCodeSchema } from "./telegram";
export { connectNoteCopy, type ConnectNoteCopy } from "./connect-note";
export {
  giveConnectReason,
  reportConnectCameBack,
  traceConnectReturn,
} from "./connect-trace-actions";
export { ownerReasonSchema, platformIdSchema } from "./connect-insight";
export { checkFinishedElsewhere } from "./connect-finish-actions";
export { checkFinishSchema, finishErrorText, sendFinishSchema } from "./connect-finish";
export {
  BACKFILL_WINDOW_MS,
  handleAccountConnected,
  handleAccountDisconnected,
  isSupportedPlatform,
  SUPPORTED_PLATFORMS,
} from "./events";
export type { ConnectOutcome } from "./events";
export { reconcileConnectedAccounts } from "./connect-reconcile";
export {
  backfillComments,
  checkAccountsHealth,
  HEALTH_CHECK_INTERVAL_MS,
  requestBackfillForAll,
} from "./health";
export { CONNECT_COOKIE } from "./connect-go";
export { safeContinueUrl } from "./connect-note";
export { loadUnfinishedConnect, reconcileOpenConnect } from "./connect-unfinished-load";
// Connecting on a phone: the rescue (9 Dec): "Finish on my computer" and its one-time link.
export {
  FINISH_PLATFORMS,
  finishStartedLine,
  unfinishedBesideFinish,
  isFinishPlatform,
  parseFinishEnded,
  type FinishPlatform,
} from "./connect-finish";
export { openFinishLink } from "./connect-finish-open";
// "Do it on my computer" (board "Connect friction", approved 15 Dec): in Before you connect.
export { FinishOnComputerButton } from "./finish-on-computer-button";
// connect_nudge to HighLevel (board "Connect friction", approved 15 Dec).
export { queueConnectNudges } from "./connect-nudge-store";
export { sendFinishLink, type SendFinishLinkResult } from "./connect-finish-actions";
export { FinishEndedView } from "./finish-ended-view";
export { FinishConfirmView } from "./finish-confirm-view";
export { ConnectTrouble, UnfinishedNote } from "./connect-unfinished-note";
export { ConnectAsk } from "./connect-ask";
export { ConnectComeBack } from "./connect-come-back";
export {
  OWNER_REASON_LABEL,
  isOwnerReason,
  stuckPlatforms,
  type OwnerReason,
  type Stuck,
  type StuckTry,
} from "./connect-insight";
export { deviceLine, readStoredClient } from "./connect-device";
export type { UnfinishedConnect } from "./connect-unfinished";
export { sweepEndedFreeMonths } from "./free-month-sweep";
export {
  asksForPage,
  contextOf,
  FACEBOOK_PICKER_PATH,
  normalReturnHref,
  pageInitials,
  pageSubline,
  parseReturnContext,
  parseSelectPageReturn,
  passThroughHref,
  pickDecision,
  pickErrorHref,
  pickedHref,
  traceOf,
} from "./facebook-page";
export type { PickCookie, PickerPage } from "./facebook-page";
export {
  connectPickedPage,
  loadPickerPages,
  PICK_COOKIE,
  pickCookieOptions,
  readPick,
  sealPick,
} from "./facebook-page-server";
export { connectFacebookPage } from "./facebook-page-actions";
export { FacebookPagePicker } from "./facebook-page-picker";
// Back from Instagram on a phone (approved 14 Dec): the return page that works signed out.
export {
  backPlatform,
  backSucceeded,
  CONNECT_BACK_PATH,
  forwardHref,
  safeBackTarget,
  signedInVia,
} from "./connect-back";
export { accountArrived, recordReturnVia } from "./connect-back-store";
export { ConnectBackView } from "./connect-back-view";
