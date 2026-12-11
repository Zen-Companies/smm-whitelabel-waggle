/**
 * Telegram's connect steps, as Zernio's /platforms/telegram/connect gives them (11 Dec): the code
 * goes to the bot in a private chat with the channel's username, not into the channel.
 */
export const TELEGRAM_BOT = "LateScheduleBot";

export function telegramSteps(bot: string, code: string | null): string[] {
  const shown = code ?? "the code";
  return [
    "Open your channel or group in Telegram.",
    `Add @${bot} (shown as “Social Media Connector”) as an admin.`,
    `Open a private chat with @${bot} and send: ${shown} @yourchannel`,
    "Private channel? Forward any message from it to the bot together with the code.",
  ];
}
