import { describe, expect, it } from "vitest";
import { quietPathEnabled } from "./quiet-path";

describe("quietPathEnabled", () => {
  it("is off unless QUIET_PATH_ENABLED is true or 1", () => {
    expect(quietPathEnabled({})).toBe(false);
    expect(quietPathEnabled({ QUIET_PATH_ENABLED: "" })).toBe(false);
    expect(quietPathEnabled({ QUIET_PATH_ENABLED: "false" })).toBe(false);
    expect(quietPathEnabled({ QUIET_PATH_ENABLED: "true" })).toBe(true);
    expect(quietPathEnabled({ QUIET_PATH_ENABLED: " TRUE " })).toBe(true);
    expect(quietPathEnabled({ QUIET_PATH_ENABLED: "1" })).toBe(true);
  });
});
