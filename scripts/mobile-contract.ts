import { writeFileSync } from "node:fs";
import path from "node:path";
import { format, resolveConfig } from "prettier";
import { bundleTypes, compilerOptions } from "./bundle-types";

// The phone app's typed contract: src/features/mobile/contract.ts with every type spelled out, so
// the app's repo needs nothing of the website's. Run it after changing an action the app calls;
// `pnpm typecheck` fails until the copy here is written again.
//
//   pnpm mobile:contract                                   writes the copy kept here
//   pnpm mobile:contract ../<app>/src/api/contract.gen.d.ts  writes it there instead

const KEPT = "src/features/mobile/contract.gen.d.ts";

async function main() {
  const out = path.resolve(process.argv[2] ?? KEPT);
  const types = bundleTypes(
    path.resolve("src/features/mobile/contract.ts"),
    compilerOptions(path.resolve("tsconfig.json")),
  );
  const text = `/* eslint-disable */\n// Written by \`pnpm mobile:contract\` in the website's repo. Don't edit it here.\n\n${types}\n`;
  const style = await resolveConfig(path.resolve(KEPT));
  writeFileSync(out, await format(text, { ...style, parser: "typescript", endOfLine: "lf" }));
  console.log(`Wrote ${out}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
