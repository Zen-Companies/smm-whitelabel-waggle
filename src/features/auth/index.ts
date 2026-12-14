// Sign-in pieces shared by the brand (tenants) and organization features (docs/auth/AUDIT.md).
export { signInNext } from "./sign-in-next";
export { continueWithGoogle } from "./google-actions";
export { GoogleButton, GoogleForm, OrDivider } from "./google-button";
export { AuthWall } from "./auth-wall";
export { AuthSplit } from "./auth-split";
export { SignupStatCards, TRUST_LINE } from "./stat-cards";
export { InAppGoogleGate } from "./in-app-google-gate";
export {
  breakerApp,
  classifyUserAgent,
  detectInApp,
  deviceOf,
  inAppName,
  isInAppBrowser,
  namedApp,
} from "./in-app-browser";
export type { BreakerApp, Device, InAppHit, NamedApp, UserAgentClass } from "./in-app-browser";
// Leaving an in-app browser (27 Nov): sign-up, sign-in, setup's Connect and Settings → Accounts.
export {
  blockedPlatforms,
  chromeIntentUrl,
  leaveSteps,
  plainPageUrl,
  safariSwitchUrl,
  switchDetails,
} from "./in-app-switch";
export type { DrawnStep, InAppWhere, LeaveSteps } from "./in-app-switch";
export { InAppCard } from "./in-app-card";
export { InAppGuard } from "./in-app-guard";
export type { RecordInAppSwitch } from "./in-app-guard";
export { OkLine, PROGRESS_SAVED, StepPhone, StepRow } from "./step-drawings";
export { isSwitchPlatform, switchNote, switchSteps } from "./switch-steps-data";
export type { SwitchPlatform } from "./switch-steps-data";
export { SwitchStepsBody } from "./switch-steps-body";
export {
  handoffLanding,
  handoffPlatform,
  handoffUrl,
  handoffUsable,
  HANDOFF_FAILED_PATH,
  HANDOFF_TTL_MS,
  HANDOFF_WINDOW_MS,
  isHandoffToken,
  mayMakeHandoff,
  parseHandoffPlatform,
  switchedLine,
} from "./sign-in-handoff";
export type { HandoffPlatform } from "./sign-in-handoff";
