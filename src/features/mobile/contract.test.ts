import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { Arrives, Json } from "./arrives";
import type * as Live from "./contract";
import type * as Written from "./contract.gen";

// contract.gen.d.ts, the file the phone app's repo gets. The type checks (expectTypeOf) are made by
// `pnpm typecheck`, not when this runs: it already reads the whole website, which takes a test too
// long. They compare types, so line endings and layout can't fail them.

type Out<Name extends keyof Written.Contract> = Written.Contract[Name]["output"];
type In<Name extends keyof Written.Contract> = Written.Contract[Name]["input"];

type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/** The actions whose types here and in the written file differ, or that only one of them has. */
type Stale = {
  [Name in keyof Live.Contract | keyof Written.Contract]: Name extends keyof Live.Contract &
    keyof Written.Contract
    ? Same<Live.Contract[Name], Written.Contract[Name]> extends true
      ? never
      : Name
    : Name;
}[keyof Live.Contract | keyof Written.Contract];

describe("contract.gen.d.ts", () => {
  it("is up to date: if not, run `pnpm mobile:contract` (checked by pnpm typecheck)", () => {
    expectTypeOf<Stale>().toBeNever();
    type Here = { route: Live.MobileRoute; error: Live.MobileError; reply: Live.MobileReply<"x"> };
    type There = {
      route: Written.MobileRoute;
      error: Written.MobileError;
      reply: Written.MobileReply<"x">;
    };
    expectTypeOf<Same<Here, There>>().toEqualTypeOf<true>();
  });

  const file = fileURLToPath(new URL("./contract.gen.d.ts", import.meta.url));

  it("compiles alone, with nothing of the website or a package", () => {
    const program = ts.createProgram([file], {
      strict: true,
      noEmit: true,
      types: [],
      lib: ["lib.es2022.d.ts"],
      skipDefaultLibCheck: true,
    });
    const problems = ts.getPreEmitDiagnostics(program);
    expect(problems.map((p) => ts.flattenDiagnosticMessageText(p.messageText, "\n"))).toEqual([]);
    const read = program.getSourceFiles().filter((f) => !program.isSourceFileDefaultLibrary(f));
    expect(read).toHaveLength(1);
  });

  it("says no `any`, imports nothing, and never names the social layer", () => {
    const text = readFileSync(file, "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const refused: string[] = [];
    const look = (node: ts.Node): void => {
      if (
        node.kind === ts.SyntaxKind.AnyKeyword ||
        ts.isImportTypeNode(node) ||
        ts.isImportDeclaration(node) ||
        (ts.isExportDeclaration(node) && node.moduleSpecifier)
      ) {
        refused.push(node.getText());
      }
      ts.forEachChild(node, look);
    };
    look(source);
    expect(refused).toEqual([]);
    expect(source.referencedFiles.concat(source.typeReferenceDirectives)).toEqual([]);
    expect(text).not.toMatch(/zernio|stripe/i);
  });
});

describe("what some actions take and answer (checked by pnpm typecheck)", () => {
  it("a Date arrives as a string", () => {
    expectTypeOf<Out<"setup.loadMissedReturn">["now"]>().toEqualTypeOf<string>();
    expectTypeOf<Out<"setup.loadMissedReturn">["since"]>().toEqualTypeOf<string>();
  });

  it("a refusal isn't an answer: it is a 422 with its words", () => {
    expectTypeOf<Out<"tenants.addBrand">>().toEqualTypeOf<{
      organizationId: string;
      brandId: string;
    }>();
    expectTypeOf<Out<"setup.writeFirstPostAction">>().toEqualTypeOf<{ ok: true; text: string }>();
    expectTypeOf<Out<"setup.sendSetupReplies">>().toEqualTypeOf<{
      sent?: number;
      skipped?: number;
    }>();
    type Refused = Extract<Written.MobileError, { code: "action_error" }>;
    expectTypeOf<Refused>().toEqualTypeOf<{
      code: "action_error";
      message: string;
      field?: string;
      own?: true;
      unticked?: string[];
      sent?: number;
    }>();
  });

  it("what only comes with a refusal isn't in the answer", () => {
    expectTypeOf<Out<"setup.confirmAiSetup">>().toEqualTypeOf<{ next: Written.MobileRoute }>();
    expectTypeOf<Out<"contacts.addContact">>().toEqualTypeOf<{ savedAt: number }>();
  });

  it("one that works without a login", () => {
    expectTypeOf<Written.Contract["tenants.signUp"]>().toEqualTypeOf<{
      input: { fullName: string; email: string; password: string };
      output: { message?: string; existing?: boolean };
    }>();
  });

  it("what may be left out may be left out, and nothing returned is null", () => {
    expectTypeOf<In<"setup.loadConnecting">>().toEqualTypeOf<{ reconcile?: boolean }>();
    expectTypeOf<Out<"setup.saveSetupScreen">>().toEqualTypeOf<null>();
    expectTypeOf<Out<"alerts.fetchUnreadCount">>().toEqualTypeOf<number>();
  });

  it("a reply says where to go next, or has data", () => {
    const opened = (reply: Written.MobileReply<{ id: string }>): string => {
      if (!reply.ok) return reply.error.code;
      if (!reply.next) return reply.data.id;
      return reply.next.route === "unknown" ? reply.next.params.path : reply.next.route;
    };
    const next = { route: "connect", params: {} } as const;
    expect(opened({ ok: true, data: null, next })).toBe("connect");
    expect(opened({ ok: true, data: { id: "a" } })).toBe("a");
  });
});

describe("Json and Arrives (checked by pnpm typecheck)", () => {
  it("say what JSON does to a value", () => {
    expectTypeOf<
      Json<{
        at: Date;
        readonly list: readonly (Date | undefined)[];
        pair: [Date, 1];
        none: undefined;
        maybe: string | undefined;
        run(): void;
        by: Record<string, Date>;
        kept: unknown;
        nothing: null;
      }>
    >().toEqualTypeOf<{
      at: string;
      list: (string | null)[];
      pair: [string, 1];
      maybe?: string;
      by: { [key: string]: string };
      kept?: unknown;
      nothing: null;
    }>();
    expectTypeOf<Json<{ big: bigint }>["big"]>().toBeNever();
  });

  it("say which of an action's results are data", () => {
    expectTypeOf<Arrives<void>>().toEqualTypeOf<null>();
    expectTypeOf<Arrives<never>>().toEqualTypeOf<null>();
    expectTypeOf<Arrives<{ ok: true } | { ok: false; error: string }>>().toEqualTypeOf<{
      ok: true;
    }>();
    expectTypeOf<Arrives<{ error?: string; id?: string } | null>>().toEqualTypeOf<{
      id?: string;
    } | null>();
    // Only words are a refusal (respond.test.ts).
    expectTypeOf<Arrives<{ error: string | null }>>().toEqualTypeOf<{ error: null }>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kept, so it can be refused
    expectTypeOf<Arrives<{ id: any }>["id"]>().toBeAny();
  });
});
