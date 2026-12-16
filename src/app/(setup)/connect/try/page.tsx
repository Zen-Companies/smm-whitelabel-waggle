import { TryFirstView } from "@/features/setup";

export const metadata = { title: "Try Waggle first" };

/**
 * Try it first (board "Try it first, round 2: one sentence", approved 15 Dec): the 30-second demo
 * before connecting, from "Not ready to connect? Try Waggle first ›" on Connect. Setup's layout signs in and
 * frames it like Connect.
 */
export default function TryFirstPage() {
  return (
    <main className="flex w-full flex-col gap-4 px-4 py-6 sm:py-10">
      <TryFirstView />
    </main>
  );
}
