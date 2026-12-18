import "server-only";
import { z } from "zod";
import * as day from "@/features/setup/day/app";
import { PLATFORM_IDS } from "@/lib/social/platforms";
import { action, type MobileAction } from "../action";

const nothing = z.object({});
const one = z.object({ id: z.uuid() });

/** Your day with Waggle. */
export const dayEntries = {
  "day.loadDayPage": action({ input: nothing, run: () => day.loadDayPage() }),
  "day.loadDay": action({ input: nothing, run: () => day.loadDay() }),
  "day.addAiAnswer": action({
    input: z.object({ text: day.aiAnswerSchema }),
    run: ({ text }) => day.addAiAnswer(text),
  }),
  "day.addTyped": action({
    input: z.object({ text: day.typedSchema }),
    run: ({ text }) => day.addTyped(text),
  }),
  // Each file goes to the private "day-files" bucket with its own `uploads` link
  // (uploadToSignedUrl), then day.filesUploaded.
  "day.addFiles": action({ input: day.filesSchema, run: day.addFiles }),
  "day.filesUploaded": action({ input: one, run: ({ id }) => day.filesUploaded(id) }),
  "day.removeThing": action({ input: one, run: ({ id }) => day.removeThing(id) }),
  "day.fixFinding": action({ input: day.fixSchema, run: day.fixFinding }),
  "day.settle": action({ input: day.settleSchema, run: day.settle }),
  "day.startDay": action({ input: day.weekdaySchema, run: day.startDay }),
  "day.writeDayLine": action({ input: one, run: ({ id }) => day.writeDayLine(id) }),
  "day.dayShown": action({ input: day.shownSchema, run: day.dayShown }),
  "day.sendLine": action({ input: one, run: ({ id }) => day.sendLine(id) }),
  "day.savePost": action({ input: day.dayPostSchema, run: day.savePost }),
  "day.askInDay": action({ input: day.askSchema, run: day.askInDay }),
  "day.teachLine": action({ input: day.teachSchema, run: day.teachLine }),
  "day.dayConnectTapped": action({
    input: z.object({ platform: z.enum(PLATFORM_IDS) }),
    run: ({ platform }) => day.dayConnectTapped(platform),
  }),
  "day.emailDay": action({ input: nothing, run: () => day.emailDay() }),
  "day.copyDayPhoto": action({ input: nothing, run: () => day.copyDayPhoto() }),
} satisfies Record<string, MobileAction>;
