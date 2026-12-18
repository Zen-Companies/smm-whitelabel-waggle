import { describe, expect, it } from "vitest";
import { mobileContext, runAsMobile } from "./context";

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

describe("runAsMobile", () => {
  it("is null outside a phone request, before and after one", async () => {
    expect(mobileContext()).toBeNull();
    await runAsMobile({ token: "t" }, async () => tick());
    expect(mobileContext()).toBeNull();
  });

  it("is seen through awaits, and returns what the work returns", async () => {
    const seen = await runAsMobile({ token: "t", orgId: "o", brandId: "b" }, async () => {
      await tick();
      return mobileContext();
    });
    expect(seen).toEqual({ token: "t", orgId: "o", brandId: "b" });
  });

  it("keeps two requests at once apart", async () => {
    const read = (token: string) =>
      runAsMobile({ token }, async () => {
        await tick();
        return mobileContext()?.token;
      });
    expect(await Promise.all([read("a"), read("b")])).toEqual(["a", "b"]);
  });

  it("works on its own copy, so a brand opened by the work never changes the caller's", async () => {
    const mine = { token: "t", brandId: "b1" };
    await runAsMobile(mine, async () => {
      mobileContext()!.brandId = "b2";
      await tick();
      expect(mobileContext()?.brandId).toBe("b2");
    });
    expect(mine.brandId).toBe("b1");
  });
});
