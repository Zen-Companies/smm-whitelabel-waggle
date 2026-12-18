import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bundleTypes } from "../scripts/bundle-types";

// What writes the phone app's contract, on small files of its own.
let dir = "";
beforeAll(() => void (dir = mkdtempSync(path.join(tmpdir(), "waggle-types-"))));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function bundle(text: string, other = "export {};"): string {
  writeFileSync(path.join(dir, "other.ts"), other);
  const file = path.join(dir, "main.ts");
  writeFileSync(file, text);
  return bundleTypes(file, {
    strict: true,
    types: [],
    lib: ["lib.es2022.d.ts"],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  });
}

describe("bundleTypes", () => {
  it("stops at unknown too, unless it is only what a type's own parameter is when left out", () => {
    expect(() => bundle("export type A = { x: { y?: unknown } };")).toThrow(
      "A.x.y: the type is unknown",
    );
    expect(() => bundle("export type A = { list: unknown[] };")).toThrow(
      "A.list[]: the type is unknown",
    );
    expect(bundle("export type Reply<T = unknown> = { data: T };")).toBe(
      `export type Reply<T = unknown> = { "data": T; };`,
    );
  });

  it("spells out types from other files, and keeps the names it exports", () => {
    const written = bundle(
      `import type { Item } from "./other";
       export type { Place } from "./other";
       import type { Place } from "./other";
       export type Reply<T = unknown> = { data: T } | { next: Place; items?: Item[] };`,
      `export interface Item { name: string; tone: "warm" | "dry" | null; by: Record<string, 1 | 2> }
       export type Place = { route: "a" | "b" };`,
    );
    expect(written).toBe(
      `export type Place = { "route": ("a") | ("b"); };\n\n` +
        `export type Reply<T = unknown> = ({ "data": T; }) | ({ "items"?: (({ ` +
        `"by": { [key: string]: (1) | (2); }; "name": string; ` +
        `"tone": ("dry") | ("warm") | (null); })[]); "next": Place; });`,
    );
  });

  it("the order things were written in doesn't show", () => {
    const one = `export type A = Pick<{ a: 1; b?: "x" | "y"; c: boolean }, "c" | "a" | "b">;`;
    const two = `type First = "y"; export type A = { c: boolean; b?: "y" | "x"; a: 1 };`;
    expect(bundle(one)).toBe(bundle(two));
  });

  it.each([
    ["any", "export type A = { list: { x: any }[] };", "A.list[].x: the type is any"],
    ["a type that can't be found", "export type A = { x: Nope };", "A.x: the type is any"],
    ["a function", "export type A = { run(): void };", "A.run: a function"],
    ["a Date", "export type A = { at: Date };", "A.at"],
    ["a bigint", "export type A = { n: bigint };", "A.n: bigint can't be sent"],
    ["itself", "type N = { next: N | null }; export type A = { x: N };", "contains itself"],
  ])("stops at %s, and says where", (_what, text, said) => {
    expect(() => bundle(text)).toThrow(said);
  });
});
