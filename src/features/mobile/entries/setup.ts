import "server-only";
import { z } from "zod";
import {
  dismissCatchUp,
  dismissTopQuestionsNotice,
  draftPulledItem,
  redraftPulledItem,
} from "@/features/catch-up";
import {
  photoMetaSchema,
  preparePhotoUpload,
  prepareVideoUpload,
  videoMetaSchema,
} from "@/features/publishing";
import * as setup from "@/features/setup/app";
import { voiceProfileSchema } from "@/lib/voice";
import { ONBOARDING_EXITS } from "@/lib/setup/onboarding";
import { action, plainFormAction, type MobileAction } from "../action";
import { toMobileRoute } from "../routes";

const nothing = z.object({});
const message = z.object({ itemId: z.uuid() });

/** Its way on is the website's page: the app's screen instead. */
async function confirmAiSetup(input: z.output<typeof setup.confirmItemsSchema>) {
  const { next, ...said } = await setup.confirmAiSetup(input);
  return { ...said, ...(next && { next: toMobileRoute(next) }) };
}

/** Setup's answers, the catch-up behind them, and the first posts. */
export const setupEntries = {
  // Where they are, and the ways out
  "setup.goToSetupScreen": action({
    input: z.object({ screen: setup.setupScreenSchema }),
    run: plainFormAction(setup.goToSetupScreen),
  }),
  "setup.saveSetupScreen": action({
    input: z.object({ screen: setup.setupScreenSchema }),
    run: ({ screen }) => setup.saveSetupScreen(screen),
  }),
  "setup.leaveOnboarding": action({
    input: z.object({ how: z.enum(ONBOARDING_EXITS) }),
    // Straight home: the website shows its plan offer first, which the app doesn't have.
    run: ({ how }) => plainFormAction(setup.leaveOnboarding)({ how, offer: "0" }),
  }),
  "setup.finishSetup": action({
    input: setup.finishSetupSchema,
    run: ({ topics, mode }) => plainFormAction(setup.finishSetup)({ topic: topics, mode }),
  }),
  "setup.skipSetupAnswers": action({ input: nothing, run: () => setup.skipSetupAnswers() }),
  "setup.finishFreeSetup": action({ input: nothing, run: () => setup.finishFreeSetup() }),
  "setup.finishFromAnswers": action({ input: nothing, run: () => setup.finishFromAnswers() }),

  // What the read found
  "setup.checkMessagesAgainAction": action({
    input: nothing,
    run: () => setup.checkMessagesAgainAction(),
  }),
  "setup.carryOnWithCommentsAction": action({
    input: nothing,
    run: () => setup.carryOnWithCommentsAction(),
  }),
  "setup.readAgainAction": action({ input: nothing, run: () => setup.readAgainAction() }),
  "setup.saveReadAnswerAction": action({
    input: setup.answerInputSchema,
    run: setup.saveReadAnswerAction,
  }),
  "setup.settleReadAnswersAction": action({
    input: nothing,
    run: () => setup.settleReadAnswersAction(),
  }),
  "setup.pickStartPathAction": action({
    input: setup.pickPathSchema,
    run: setup.pickStartPathAction,
  }),
  "setup.clearStartPathAction": action({
    input: nothing,
    run: () => setup.clearStartPathAction(),
  }),

  // Answering what's waiting
  "setup.sendSetupReplies": action({
    input: z.object({
      pairs: setup.replyPairsSchema,
      next: setup.setupScreenSchema.nullable().default(null),
    }),
    run: setup.sendSetupReplies,
  }),
  "setup.answerWaitingMessage": action({
    input: setup.waitingAnswerSchema,
    run: setup.answerWaitingMessage,
  }),
  "setup.skipWaitingMessages": action({
    input: z.object({ itemIds: setup.itemIdsSchema }),
    run: setup.skipWaitingMessages,
  }),
  "setup.teachFactAnswer": action({ input: setup.factAnswerSchema, run: setup.teachFactAnswer }),
  "setup.saveKnownFact": action({ input: setup.knownFactSchema, run: setup.saveKnownFact }),
  "setup.sendAnswer": action({ input: setup.sendAnswerSchema, run: setup.sendAnswer }),
  "setup.undoAnswer": action({
    input: setup.sendAnswerSchema.pick({ itemId: true, draftId: true }),
    run: setup.undoAnswer,
  }),
  "setup.checkReply": action({ input: message, run: ({ itemId }) => setup.checkReply(itemId) }),
  "setup.writeAnswer": action({ input: message, run: ({ itemId }) => setup.writeAnswer(itemId) }),
  "setup.writeAgainAnswer": action({
    input: message,
    run: ({ itemId }) => setup.writeAgainAnswer(itemId),
  }),
  "setup.teachAnswer": action({ input: setup.waitingAnswerSchema, run: setup.teachAnswer }),
  "setup.recordAnswerStep": action({
    input: setup.answerStepSchema,
    run: ({ step, details }) => setup.recordAnswerStep(step, details),
  }),
  "catch-up.draftPulledItem": action({
    input: message,
    run: ({ itemId }) => draftPulledItem(itemId),
  }),
  "catch-up.redraftPulledItem": action({
    input: message,
    run: ({ itemId }) => redraftPulledItem(itemId),
  }),
  "catch-up.dismissCatchUp": action({
    input: setup.itemIdSchema,
    run: plainFormAction(dismissCatchUp),
  }),
  "catch-up.dismissTopQuestionsNotice": action({
    input: setup.itemIdSchema,
    run: plainFormAction(dismissTopQuestionsNotice),
  }),

  // The conversation with Waggle
  "setup.saveChatAnswer": action({ input: setup.chatAnswerSchema, run: setup.saveChatAnswer }),
  "setup.skipIntoChat": action({ input: nothing, run: () => setup.skipIntoChat() }),
  "setup.saveChatLog": action({ input: setup.chatLogSchema, run: setup.saveChatLog }),
  "setup.typeToWaggle": action({ input: setup.typedInputSchema, run: setup.typeToWaggle }),
  "setup.saveChatFact": action({ input: setup.chatFactSchema, run: setup.saveChatFact }),
  "setup.saveChatHours": action({ input: setup.chatHoursSchema, run: setup.saveChatHours }),
  "setup.askMeInstead": action({ input: setup.entryIdSchema, run: setup.askMeInstead }),

  // Set up with your AI
  "setup.setUpWithAiAnyway": action({ input: nothing, run: () => setup.setUpWithAiAnyway() }),
  "setup.chooseTeachWay": action({
    input: z.object({
      way: z.enum(["ai", "questions"]),
      from: z.enum(["setup", "teach"]).optional(),
      /** Straight to pasting what their AI said. */
      then: z.literal("paste").optional(),
    }),
    run: plainFormAction(setup.chooseTeachWay),
  }),
  "setup.editSetupItem": action({ input: setup.editItemSchema, run: setup.editSetupItem }),
  "setup.removeSetupItem": action({ input: setup.itemIdSchema, run: setup.removeSetupItem }),
  "setup.confirmAiSetup": action({ input: setup.confirmItemsSchema, run: confirmAiSetup }),
  "setup.pasteSetup": action({ input: setup.pastedSchema, run: setup.pasteSetup }),
  "setup.saveVoice": action({ input: voiceProfileSchema, run: setup.saveVoice }),

  // The first post, and the 3 after it
  "setup.saveFirstPostFact": action({
    input: setup.postFactSchema,
    run: setup.saveFirstPostFact,
  }),
  "setup.skipFirstPostFact": action({
    input: setup.skippedFactSchema,
    run: setup.skipFirstPostFact,
  }),
  "setup.loadPagePhotos": action({ input: nothing, run: () => setup.loadPagePhotos() }),
  "setup.copyPagePhotoAction": action({
    input: setup.pagePhotoSchema,
    run: setup.copyPagePhotoAction,
  }),
  // A photo or video is PUT to `uploadUrl`, then posted by its `publicUrl`.
  "publishing.preparePhotoUpload": action({ input: photoMetaSchema, run: preparePhotoUpload }),
  "publishing.prepareVideoUpload": action({ input: videoMetaSchema, run: prepareVideoUpload }),
  "setup.firstPostIdeasAction": action({
    input: setup.postIdeasSchema,
    run: setup.firstPostIdeasAction,
  }),
  "setup.writeFirstPostAction": action({
    input: setup.writePostSchema,
    run: setup.writeFirstPostAction,
  }),
  "setup.postFirstPost": action({ input: setup.firstPostSchema, run: setup.postFirstPost }),
  "setup.firstPostStatus": action({
    input: setup.sentPostSchema.partial(),
    run: setup.firstPostStatus,
  }),
  "setup.writeNextPostsAction": action({
    input: nothing,
    run: () => setup.writeNextPostsAction(),
  }),
  "setup.scheduleNextPostsNow": action({
    input: nothing,
    run: () => setup.scheduleNextPostsNow(),
  }),
  "setup.postSavedPost": action({ input: setup.savedPostSchema, run: setup.postSavedPost }),
  "setup.savedPostStatus": action({ input: setup.savedPostIdSchema, run: setup.savedPostStatus }),
} satisfies Record<string, MobileAction>;
