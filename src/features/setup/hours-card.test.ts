import { expect, it } from "vitest";
import { clockLabel } from "./hours-card";

it("times read as a clock: minutes always, a space before AM/PM", () => {
  expect(clockLabel(0)).toBe("12:00 AM");
  expect(clockLabel(60)).toBe("1:00 AM");
  expect(clockLabel(90)).toBe("1:30 AM");
  expect(clockLabel(9 * 60)).toBe("9:00 AM");
  expect(clockLabel(12 * 60)).toBe("12:00 PM");
  expect(clockLabel(17 * 60 + 30)).toBe("5:30 PM");
});
