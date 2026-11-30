import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    // `server-only` throws outside React Server Components; tests run server code directly.
    alias: [
      {
        find: /^server-only$/,
        replacement: fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
      },
      {
        // next/font/google only works inside Next's compiler (the Cyber tag's font).
        find: /^next\/font\/google$/,
        replacement: fileURLToPath(new URL("./tests/stubs/next-font-google.ts", import.meta.url)),
      },
    ],
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    // Needs local Supabase: `pnpm test:integration`.
    exclude: ["tests/integration/**", "node_modules/**"],
  },
});
