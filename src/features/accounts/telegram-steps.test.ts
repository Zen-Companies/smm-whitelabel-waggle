import { describe, expect, it } from "vitest";
import { TELEGRAM_BOT, telegramSteps } from "./telegram-steps";

describe("telegramSteps", () => {
  it("sends the code to the bot in a private chat with the channel's username", () => {
    expect(telegramSteps(TELEGRAM_BOT, "ZRN-ABC123")).toEqual([
      "Open your channel or group in Telegram.",
      "Add @LateScheduleBot (shown as “Social Media Connector”) as an admin.",
      "Open a private chat with @LateScheduleBot and send: ZRN-ABC123 @yourchannel",
      "Private channel? Forward any message from it to the bot together with the code.",
    ]);
  });

  it("names the code generically until it arrives, and never says to send it in the channel", () => {
    const steps = telegramSteps("OtherBot", null);
    expect(steps[2]).toBe("Open a private chat with @OtherBot and send: the code @yourchannel");
    expect(steps.join(" ")).not.toMatch(/in the channel/);
  });
});
