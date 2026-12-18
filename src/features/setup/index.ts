// Setup, Walter's flow (approved 20 Nov): 1 Connect (/welcome) · 2 See what you missed · 3 Check
// Waggle's answers (/setup, one screen at a time).
export { SetupView } from "./setup-view";
export { FirstPostPage } from "./first-post-page";
// Quiet accounts, part 3 (approved 4 Dec): step 5, What's waiting (6b) and "You're on Solo".
export { NextPostsPage } from "./next-posts-page";
export { WaitingPostsView } from "./waiting-posts";
export { ScheduledView } from "./scheduled-view";
export { GetKnownCard } from "./get-known-card";
export { scheduleWantedPosts } from "./next-posts-schedule";
// Part 4: the results email after the read (quiet and new paths), sent by the jobs route.
export { sendResultsEmails } from "./results-email-send";
export { nextPostsSummary } from "./next-posts-data";
export { ReadyLine } from "./ready-line";
export { WelcomeConnect } from "./welcome-connect";
export { loadConnectOrg, loadConnectTry } from "./connect-data";
// A hello from Jason, the founder (owner, 11 Dec), at the top of Connect.
export { FounderHelloCard } from "./founder-hello-card";
export { FOUNDER_HELLO_COOKIE, showsFounderHello } from "./founder-hello";
export { SetupStepper } from "./setup-frame";
export { connectProblem, isInAppBrowser } from "./first-connect";
export { deviceOf } from "./connect-help";
export { currentStep, setupEntry, stepsDone } from "./flow";
export type { SetupStep } from "./flow";
export { loadSetupConnected, loadSetupStrip } from "./setup-data";
export { loadConnecting, loadReadingProgress } from "./reading-data";
export { buildBusinessProfiles, buildProfileAfterConnect } from "./profile-run";
// What customers wanted, in plain words (also the weekly check-up's "What people wanted", 26 Nov).
export { setupTopic, TOPIC_LABEL } from "./topics";
// The business type from the profile (Automations' Inbox suggestions, 10 Dec).
export { kindFromProfile } from "./starter";
export type { SetupTopic } from "./topics";
// Card-first onboarding, after the card (approved 30 Nov).
export { FreeMonthStarted } from "./free-month-started";
export { BusinessNameFirst } from "./business-name-first";
export { asksBusinessName } from "./card-first";
// Free is back (board "The whole Free flow", approved 1 Dec): What's waiting + answering.
export { loadMorePlaces } from "./missed-data";
export {
  MissedAnswerLoading,
  MissedAnswerView,
  MissedReturnView,
  waitingSummary,
} from "./missed-view";
export { PlatformsHook, WorkerBeeHook } from "./platforms-hook";
export { NewPlatformView } from "./new-platform-view";
export { freeGate } from "./missed-visit";
// The setup header (owner, 7 Dec): its way out and when the organization switcher shows.
export { headerExit, showsOrgSwitcher } from "./header-exit";
// The ways out of onboarding (owner, 10 Dec): Finish later and Go to my home.
export { ExitLink } from "./exit-link";
export { BackGuard } from "./back-guard";
export { HeaderExitView } from "./header-exit-view";
// Combined onboarding, part 4 (approved 5 Dec): a Free owner's Today is Walter's Free home.
export { FreeTodayOr } from "./free-today";

export { FIRST_POST_FROM } from "./first-post";

// Combined onboarding, part 2 (approved 5 Dec): the DMs path, Walter's 6 → 11.
export { DmsAnswerView } from "./dms-answer-view";
export { DmsPlanView } from "./dms-plan-view";
export { NextAccountView } from "./next-account-view";
export { ConnectedView } from "./connected-view";
export { loadPriceTip } from "./price-tip";
export { areInLine } from "./dms-path";

// Combined onboarding, part 3 (approved 5 Dec): lane 3, Get more engagement, and the Free home.
export { EngagementPlanView, engagementCheckoutHref } from "./engagement-plan-view";
// Set up with your AI (approved 30 Nov): the choice, connect your AI, live, review, paste.
export { setUpWithAiAnyway } from "./actions";
export { saveVoice } from "./ai-actions";
export { VoiceCardTeach } from "./voice-teach";
// Your day with Waggle (approved 17 Dec): before connecting, from the card on Connect.
export { DayPage } from "./day/page";
