import { describe, expect, it, vi } from "vitest";
import { joinHeard, listen, speechProblem, type Recognition } from "./speech";

const fake = () =>
  ({ start: vi.fn(), stop: vi.fn(), abort: vi.fn() }) as unknown as Recognition & {
    start: ReturnType<typeof vi.fn>;
  };
const results = (...said: string[]) => ({
  results: said.map((transcript) => ({ 0: { transcript } })),
});
const run = (before = "") => {
  const r = fake();
  const onText = vi.fn();
  const onEnd = vi.fn();
  const on = listen(r, { lang: "es-MX", before, onText, onEnd });
  return { r, onText, onEnd, on };
};

describe("Say it: the browser's own speech recognition (no real microphone here)", () => {
  it("listens in the browser's language; the words follow what's in the box as they're said", () => {
    const { r, onText } = run("Cakes in Austin. ");
    expect(r).toMatchObject({ lang: "es-MX", continuous: true, interimResults: true });
    expect(r.start).toHaveBeenCalledTimes(1);
    r.onresult!(results("no wedding"));
    r.onresult!(results("no wedding cakes ", " pickup only"));
    expect(onText.mock.calls.map((c) => c[0])).toEqual([
      "Cakes in Austin. no wedding",
      "Cakes in Austin. no wedding cakes pickup only",
    ]);
  });

  it("Android gives each piece again, longer: said once", () => {
    expect(joinHeard(["no", "No wedding", "no wedding cakes", "pickup only"])).toBe(
      "no wedding cakes pickup only",
    );
    expect(joinHeard(["", "  "])).toBe("");
  });

  it("the microphone refused, nothing heard, or a browser that can't: each says so", () => {
    const ended = (error: string) => {
      const { r, onEnd } = run();
      r.onerror!({ error });
      r.onend!();
      return onEnd.mock.calls[0]![0];
    };
    expect(ended("not-allowed")).toBe("blocked");
    expect(ended("service-not-allowed")).toBe("blocked");
    expect(ended("no-speech")).toBe("nothing");
    expect(ended("network")).toBe("broken");
    expect(ended("aborted")).toBeNull();
    expect(speechProblem("no-speech", true)).toBeNull();
  });

  it("silent giving up says it heard nothing; stopping it themselves says nothing", () => {
    const silent = run();
    silent.r.onend!();
    expect(silent.onEnd).toHaveBeenCalledWith("nothing");
    const stopped = run();
    stopped.on.stop();
    stopped.r.onend!();
    expect(stopped.onEnd).toHaveBeenCalledWith(null);
  });

  it("typing, adding or leaving: the microphone goes off and nothing heard later lands", () => {
    const { r, on } = run();
    on.cancel();
    expect(r.abort).toHaveBeenCalled();
    expect([r.onresult, r.onerror, r.onend]).toEqual([null, null, null]);
  });
});
