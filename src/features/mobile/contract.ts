import type { z } from "zod";
import type { Arrives } from "./arrives";
import type { registry } from "./registry";

// What the phone app's code is checked against. `pnpm mobile:contract` writes everything exported
// here, with nothing left to import, into contract.gen.d.ts (and the app's repo). Types only.

type Registry = typeof registry;

/** Each action: what the app may send, and the `data` it gets. */
export type Contract = {
  [Name in keyof Registry]: {
    input: z.input<Registry[Name]["input"]>;
    output: Arrives<Awaited<ReturnType<Registry[Name]["run"]>>>;
  };
};

export type { MobileError, MobileReply } from "./respond";
export type { MobileRoute } from "./routes";
