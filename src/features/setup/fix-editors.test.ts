import { expect, it } from "vitest";
import { contactProblem } from "./chat-editors";
import { countryOfNumber, localPart } from "./fix-editors";
import { formatPhone, normalizePhone } from "@/lib/phone";

it("the contact editor reads a saved number's country and saves numbers as sign-up does", () => {
  expect(countryOfNumber("+63 912 345 6789")).toBe("PH");
  expect(countryOfNumber("+1 (555) 201-8890")).toBe("US");
  expect(countryOfNumber("0917 555 2018")).toBe("US");
  expect(localPart("+1 (555) 201-8890", "US")).toBe("(555) 201-8890");
  expect(localPart("+639123456789", "PH")).toBe("9123456789");

  const ph = normalizePhone("PH", "0912 345 6789");
  expect(ph.ok).toBe(true);
  const short = normalizePhone("US", "01293910");
  expect(short.ok).toBe(false);
  if (ph.ok) expect(contactProblem(formatPhone(ph.e164), "")).toBeNull();
});
