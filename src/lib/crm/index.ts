// Waggle → CRM (GoHighLevel): the contract and the queue. Sending lives in features/crm.
// Start with features/crm/README.md.
export {
  CRM_ACCOUNT_FIELDS,
  CRM_CONNECT_FIELDS,
  CRM_EVENTS,
  CRM_READ_FIELDS,
  CRM_FIELDS,
  CRM_FIELDS_ONLY,
  CRM_OWNER_FIELDS,
  CRM_INACTIVE_AFTER_DAYS,
  CRM_MIN_GAP_MS,
  CRM_NOTE_ONLY,
  CRM_EXTRA_TAGS,
  CRM_TRIGGER_TAG,
  isCrmEvent,
} from "./catalog";
export type {
  CrmAccountField,
  CrmConnectField,
  CrmEvent,
  CrmField,
  CrmOwnerField,
  CrmReadField,
} from "./catalog";
export { cancelUndoneKey, lifecycleEvents } from "./lifecycle";
export {
  accountDeletedKey,
  deletedOnDay,
  queueAccountDeleted,
  withdrawLoginDeleted,
} from "./account-deleted";
export type { AccountDeletedVia } from "./account-deleted";
export type { BillState, LifecycleEvent } from "./lifecycle";
export {
  organizationHasPaid,
  organizationOwners,
  queueCrmEvent,
  queueForOwners,
  queueQuietly,
} from "./queue";
export type { QueuedCrmEvent } from "./queue";
export {
  creditedMonthEnd,
  friendMonthApplied,
  readableDay,
  referralDedupeKey,
  referralLinkDedupeKey,
  referralLinkFields,
  referralRewardedFields,
  referralSendAfter,
  signupReferralFields,
} from "./referral";
export type { OtherSide, ReferralRole } from "./referral";
export { firstTouchUtm, parseUtmCookie, UTM_COOKIE, UTM_FIELDS, utmFromParams } from "./utm";
export type { Utm } from "./utm";
export { phoneUpsert } from "./phone";
export type { ContactPhone, PhoneUpsert } from "./phone";
