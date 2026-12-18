import "server-only";
import { z } from "zod";
import { dismissIdleNotice } from "@/features/idle";
import * as today from "@/features/today/app";
import { checkNowAction, weeklyProgressAction } from "@/features/weekly";
import { action, type MobileAction } from "../action";

const nothing = z.object({});

/** Today, the home. Nothing that pays, prices or leads to a plan is in any answer. */
export const todayEntries = {
  // `free: true`: the owner's Today is Walter's Free home, read with today.loadFreeToday.
  "today.loadToday": action({ input: nothing, run: () => today.loadTodayForApp() }),
  "today.loadFreeToday": action({ input: nothing, run: () => today.loadFreeTodayForApp() }),
  // Your week's Check now (once a day), then its progress every few seconds.
  "weekly.checkNowAction": action({ input: nothing, run: () => checkNowAction() }),
  "weekly.weeklyProgressAction": action({
    input: z.object({ runId: z.uuid() }),
    run: ({ runId }) => weeklyProgressAction(runId),
  }),
  "idle.dismissIdleNotice": action({ input: nothing, run: () => dismissIdleNotice() }),
} satisfies Record<string, MobileAction>;
