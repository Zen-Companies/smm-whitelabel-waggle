import { describe, expect, it } from "vitest";
import {
  CRM_ACCOUNT_FIELDS,
  CRM_CONNECT_FIELDS,
  CRM_EVENTS,
  CRM_FIELDS,
  CRM_FIELDS_ONLY,
  CRM_NOTE_ONLY,
  isCrmEvent,
} from "./catalog";

describe("CRM catalog", () => {
  it("has the three account events (30 Nov), each described", () => {
    for (const e of ["email_changed", "cancel_undone", "account_deleted"]) {
      expect(isCrmEvent(e)).toBe(true);
      expect(CRM_EVENTS[e as keyof typeof CRM_EVENTS].length).toBeGreaterThan(20);
    }
    expect(isCrmEvent("account_closed")).toBe(false);
  });

  it("the three are full events: fields and the trigger tag, not a note or fields only", () => {
    for (const e of ["email_changed", "cancel_undone", "account_deleted"] as const) {
      expect(CRM_NOTE_ONLY.has(e)).toBe(false);
      expect(CRM_FIELDS_ONLY.has(e)).toBe(false);
    }
  });

  it("the new fields are their own, outside the every-event list", () => {
    expect(CRM_ACCOUNT_FIELDS).toEqual(["waggle_old_email", "waggle_deleted_on"]);
    for (const k of CRM_ACCOUNT_FIELDS) {
      expect(CRM_FIELDS as readonly string[]).not.toContain(k);
      expect(CRM_CONNECT_FIELDS as readonly string[]).not.toContain(k);
    }
  });

  it("event names fit the queue's check (lowercase, under 41 characters)", () => {
    for (const e of Object.keys(CRM_EVENTS)) expect(e).toMatch(/^[a-z][a-z0-9_]{1,40}$/);
  });
});

describe("business_request (Talk to us, 5 Dec)", () => {
  it("is a full event: fields and the trigger tag, so Walter's team sees it", () => {
    expect(isCrmEvent("business_request")).toBe(true);
    expect(CRM_NOTE_ONLY.has("business_request")).toBe(false);
    expect(CRM_FIELDS_ONLY.has("business_request")).toBe(false);
  });
});

describe("connect_nudge (15 Dec)", () => {
  it("is a full event (fields and the trigger tag), described for Walter", () => {
    expect(isCrmEvent("connect_nudge")).toBe(true);
    expect(CRM_EVENTS.connect_nudge.length).toBeGreaterThan(20);
    expect(CRM_NOTE_ONLY.has("connect_nudge")).toBe(false);
    expect(CRM_FIELDS_ONLY.has("connect_nudge")).toBe(false);
    expect(CRM_CONNECT_FIELDS).toContain("waggle_connect_nudge");
  });
});
