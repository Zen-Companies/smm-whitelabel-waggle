import "server-only";
import { z } from "zod";
import {
  checkFinishedElsewhere,
  checkFinishSchema,
  checkTelegram,
  connectErrorSchema,
  connectionLabel,
  connectNoteCopy,
  finishErrorText,
  giveConnectReason,
  notInApp,
  ownerReasonSchema,
  platformIdSchema,
  reportConnectCameBack,
  sendFinishLink,
  sendFinishSchema,
  startConnect,
  startTelegram,
  telegramCodeSchema,
  traceConnectReturn,
  type ConnectNoteCopy,
  type SendFinishLinkResult,
} from "@/features/accounts";
import { makeFirstBrand, sendFinishLinkFromConnect } from "@/features/setup/app";
import { openBrandOrgId } from "@/features/tenants";
import { action, type MobileAction } from "../action";

type AppNote = Omit<ConnectNoteCopy, "costs">;

/** The website's note, without its price list: that the platform charges is still said. */
function appNote(platform: string): AppNote {
  const { costs, ...note } = connectNoteCopy(platform, connectionLabel(platform));
  if (!costs) return note;
  return { ...note, access: `${note.access} ${note.platform} charges for what is used.` };
}

type AppConnect =
  /** Open this in the phone's sign-in window. It ends at waggle://connect/done. */
  | { kind: "open"; url: string }
  /** Show this first; Continue asks again with noteSeen. */
  | { kind: "note"; note: AppNote }
  | { kind: "connected" }
  /** The plan's accounts are all in use. No link: the app doesn't sell plans. */
  | { kind: "upgrade" }
  | { error: string };

async function startAppConnect(input: {
  platform: string;
  noteSeen?: boolean;
}): Promise<AppConnect> {
  const { platform } = input;
  // Refused before the first business is made for it. startConnect refuses it too.
  const refused = notInApp(platform);
  if (refused) return { error: refused };
  // The organization's first business is made by its first connect, as on Connect.
  if (!(await openBrandOrgId())) await makeFirstBrand({ zernio: true });
  const started = await startConnect(platform, input.noteSeen ? "tab" : "here");
  switch (started.kind) {
    case "go":
    case "open":
      return { kind: "open", url: started.url };
    case "note":
      return { kind: "note", note: appNote(platform) };
    case "error":
      return { error: started.text };
    case "upgrade":
    case "connected":
      return { kind: started.kind };
  }
}

async function startAppTelegram() {
  const started = await startTelegram();
  if ("upgrade" in started) return { kind: "upgrade" as const };
  if ("error" in started) return started;
  const { code, expiresAt, botUsername } = started;
  return { kind: "code" as const, code, expiresAt, botUsername };
}

/** The website's own words for a link that wasn't sent. */
const inWords = (sent: SendFinishLinkResult) =>
  sent.ok ? sent : { error: finishErrorText(sent.error) };

/** Connecting a platform, and what the app saw of the sign-in. */
export const connectEntries = {
  "accounts.startConnect": action({
    input: z.object({
      platform: platformIdSchema,
      /** "Before you connect" was shown. */
      noteSeen: z.boolean().optional(),
    }),
    run: startAppConnect,
  }),
  // The sign-in came back with an error. One that worked is not reported: the account arriving
  // closes the try, and closing it here first would stop setup.current looking for the account.
  "accounts.traceConnectReturn": action({
    input: z.object({ platform: platformIdSchema, error: connectErrorSchema }),
    run: (returned) => traceConnectReturn(returned, true),
  }),
  // The window was closed before it came back.
  "accounts.reportConnectCameBack": action({
    input: z.object({ platform: platformIdSchema }),
    run: ({ platform }) => reportConnectCameBack(platform),
  }),
  "accounts.giveConnectReason": action({
    input: ownerReasonSchema,
    // Checked again by the action, which takes a missing note, not a null one.
    run: ({ note, ...answer }) => giveConnectReason({ ...answer, ...(note && { note }) }),
  }),
  "accounts.startTelegram": action({ input: z.object({}), run: startAppTelegram }),
  "accounts.checkTelegram": action({
    input: z.object({ code: telegramCodeSchema }),
    run: ({ code }) => checkTelegram(code),
  }),
  // "Finish on my computer": emails the login's own address; the link never comes back here.
  "accounts.sendFinishLink": action({
    input: sendFinishSchema,
    run: async (input) => inWords(await sendFinishLink(input)),
  }),
  "setup.sendFinishLinkFromConnect": action({
    input: checkFinishSchema,
    run: async ({ platform }) => inWords(await sendFinishLinkFromConnect(platform)),
  }),
  "accounts.checkFinishedElsewhere": action({
    input: checkFinishSchema,
    run: checkFinishedElsewhere,
  }),
} satisfies Record<string, MobileAction>;
