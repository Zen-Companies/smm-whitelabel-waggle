// Funnel drop-off alerts (4 Dec): the public API of the watcher.
export {
  FLOOD_LIMIT_PER_HOUR,
  sweepFunnelAlerts,
  type FunnelSweepDeps,
  type FunnelSweepSummary,
} from "./sweep";
export type { DropOff, DropOffKind } from "./detect";
export { checkOfferDrift } from "./offer";
export {
  countDay,
  formatSummary,
  sendDailySummary,
  summaryDue,
  type DayCounts,
} from "./summary";
