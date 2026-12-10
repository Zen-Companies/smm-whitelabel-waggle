// The automations feature's server API for other features (Business info, Pause all replies,
// the jobs): decisions 11–13 of the Teach redesign, part 3. Kept apart from index.ts so the
// features that call it don't import the automations screens (and Business info doesn't import
// itself back through the chat).
export { afterFactsChanged, factsBefore } from "./fact-sync-store";
export type { FactSnapshot } from "./fact-sync";
export { setAutomationsPaused, syncAccountAutomations } from "./holds-store";
