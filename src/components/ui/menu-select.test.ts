import { describe, expect, it } from "vitest";
import { findByTyping } from "./menu-select";

describe("type-to-find in the dropdown (16 Dec)", () => {
  const labels = [
    "United States  +1",
    "Tunisia  +216",
    "Türkiye  +90",
    "Turkmenistan  +993",
    "Côte d’Ivoire  +225",
  ];
  it("jumps to the first label starting with what was typed, accents ignored", () => {
    expect(findByTyping(labels, "u")).toBe(0);
    expect(findByTyping(labels, "tu")).toBe(1);
    expect(findByTyping(labels, "turk")).toBe(2);
    expect(findByTyping(labels, "TURKM")).toBe(3);
    expect(findByTyping(labels, "cote")).toBe(4);
  });
  it("nothing typed or no match: -1", () => {
    expect(findByTyping(labels, " ")).toBe(-1);
    expect(findByTyping(labels, "zz")).toBe(-1);
  });
});
