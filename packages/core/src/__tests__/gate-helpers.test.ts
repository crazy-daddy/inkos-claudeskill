import { describe, expect, it } from "vitest";
import { GateRed, gateAssertions, runMarked } from "./helpers/gate.js";

describe("goal gate helpers", () => {
  it("reports a failing zone as xfail", async () => {
    await expect(runMarked(() => gateAssertions(() => expect(1).toBe(2)))).resolves.toBe("xfail");
  });

  it("reports an error outside the zone as a setup failure", async () => {
    const outcome = await runMarked(() => { throw new Error("setup"); });
    expect(outcome).toEqual({ setupFailure: new Error("setup") });
  });

  it("reports a passing zone as xpass", async () => {
    await expect(runMarked(() => gateAssertions(() => expect(1).toBe(1)))).resolves.toBe("xpass");
  });

  it("lets a non-assertion error out of the zone unchanged", () => {
    let caught: unknown;
    try {
      gateAssertions(() => { throw new TypeError("x"); });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(TypeError);
    expect(caught).not.toBeInstanceOf(GateRed);
  });
});
