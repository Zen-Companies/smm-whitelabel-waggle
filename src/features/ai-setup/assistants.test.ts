import { describe, expect, it } from "vitest";
import {
  AI_ASSISTANTS,
  AI_KEYS,
  aiKeyOf,
  mcpAddress,
  START_MESSAGE,
  stepParts,
} from "./assistants";

describe("Connect your AI", () => {
  it("knows an assistant by the name it connected with", () => {
    expect(aiKeyOf("Claude")).toBe("claude");
    expect(aiKeyOf("claude.ai")).toBe("claude");
    expect(aiKeyOf("ChatGPT")).toBe("chatgpt");
    expect(aiKeyOf("OpenAI connector")).toBe("chatgpt");
    expect(aiKeyOf("Grok")).toBe("grok");
    expect(aiKeyOf("xAI")).toBe("grok");
    expect(aiKeyOf("Cursor")).toBeNull();
    expect(aiKeyOf(null)).toBeNull();
  });

  it("builds Waggle's address from the app's URL", () => {
    expect(mcpAddress("https://app.gowaggle.ai/")).toBe("https://app.gowaggle.ai/api/mcp");
    expect(mcpAddress("http://localhost:3000")).toBe("http://localhost:3000/api/mcp");
  });

  it("every assistant has the link in its steps, https connectors and a phone note", () => {
    for (const k of AI_KEYS) {
      const a = AI_ASSISTANTS[k];
      expect(
        a.steps.some((s) => s.includes("{link}")),
        k,
      ).toBe(true);
      expect(a.connectorsUrl, k).toMatch(/^https:\/\//);
      expect(a.phone, k).toMatch(/^On a phone/);
    }
  });

  it("types the message only where the vendor documents it (Claude's app link)", () => {
    expect(AI_ASSISTANTS.claude.openChat).toMatchObject({
      typed: true,
      href: `claude://claude.ai/new?q=${encodeURIComponent(START_MESSAGE)}`,
    });
    expect(AI_ASSISTANTS.chatgpt.openChat.typed).toBe(false);
    expect(AI_ASSISTANTS.grok.openChat.typed).toBe(false);
    expect(AI_ASSISTANTS.chatgpt.openChat.href).not.toContain("?q=");
  });

  it("splits a step into plain, bold and the link", () => {
    expect(stepParts("In Claude: **Customize → Connectors**, paste {link}")).toEqual([
      { text: "In Claude: ", bold: false },
      { text: "Customize → Connectors", bold: true },
      { text: ", paste ", bold: false },
      { link: true },
    ]);
  });
});
