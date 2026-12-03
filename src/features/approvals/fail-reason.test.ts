import { describe, expect, it } from "vitest";
import { canRetry } from "./decisions";
import { failReason, heldReasonFromDetails } from "./inbox-data";

describe("which step a failed message stopped at (3 Dec)", () => {
  it("still being read: couldn't read; sorted, no reply yet: couldn't write; later: couldn't send", () => {
    expect(failReason("new")).toBe("read_failed");
    expect(failReason("classified")).toBe("draft_failed");
    expect(failReason("approved")).toBe("retries_exhausted");
    expect(failReason(undefined)).toBe("retries_exhausted");
  });

  it("reads it from the failed status change, as the Inbox and Analytics do", () => {
    expect(heldReasonFromDetails({ reason: "fail", step: "new", attempts: 3 })).toBe("read_failed");
    expect(heldReasonFromDetails({ reason: "fail", step: "sending" })).toBe("retries_exhausted");
  });
});

describe("Try again (4 Dec)", () => {
  it("only for a message Waggle couldn't read or write a reply for, never a failed send", () => {
    expect(canRetry("new")).toBe(true);
    expect(canRetry("classified")).toBe(true);
    expect(canRetry("drafted")).toBe(false);
    expect(canRetry("sending")).toBe(false);
    expect(canRetry(undefined)).toBe(false);
  });
});
