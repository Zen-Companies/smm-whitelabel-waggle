import { beforeEach, expect, it, vi } from "vitest";

// The website's Add a brand form. Making the brand: tests/integration/mobile-onboarding.test.ts.
const make = vi.hoisted(() => vi.fn());
vi.mock("./add-brand", () => ({ makeNamedBrand: make }));
vi.mock("./brands", () => ({ openBrand: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`to ${to}`);
  },
}));
import { addBrand } from "./brand-actions";

const ORG = "6f1c2c52-6f0d-4d0c-9d1c-0f6a3f2d9b11";
const send = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return addBrand({}, form);
};
beforeEach(() => void make.mockReset());

it("goes on to setup, or to Today after Connect later", async () => {
  make.mockResolvedValue({ organizationId: ORG, brandId: "b" });
  await expect(send({ name: "Bloom", orgId: ORG })).rejects.toThrow("to /setup");
  await expect(send({ name: "Bloom", next: "/today" })).rejects.toThrow("to /today");
  await expect(send({ name: "Bloom", next: "https://evil.com" })).rejects.toThrow("to /setup");
  expect(make.mock.calls[0]).toEqual([{ name: "Bloom", orgId: ORG }]);
  // Not an id: the open organization.
  await expect(send({ name: "Bloom", orgId: "x" })).rejects.toThrow("to /setup");
  expect(make.mock.lastCall).toEqual([{ name: "Bloom" }]);
});

it("a refusal is said in place, with what was typed kept", async () => {
  make.mockResolvedValue({ error: "Enter the name." });
  expect(await send({ name: "  " })).toEqual({ error: "Enter the name.", name: "  " });
});
