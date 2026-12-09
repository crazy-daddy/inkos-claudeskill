// Goal gate helpers (vitest form of xfail(strict=True, raises=GateRed)).
// Identical copies live in core, cli and studio: tsc rootDir forbids
// cross-package test imports.
import { it } from "vitest";

/** A gate test is red inside its zone: an assertion of the zone failed. */
export class GateRed extends Error {
  constructor(readonly cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "GateRed";
  }
}

/** The zone: one assertion comparing an object built in setup. */
export function gateAssertions(zone: () => void): void {
  try {
    zone();
  } catch (error) {
    if (error instanceof Error && error.name === "AssertionError") throw new GateRed(error);
    throw error;
  }
}

export type MarkedOutcome = "xfail" | "xpass" | { setupFailure: unknown };

export async function runMarked(fn: () => unknown | Promise<unknown>): Promise<MarkedOutcome> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof GateRed) return "xfail";
    return { setupFailure: error };
  }
  return "xpass";
}

/** A graduated gate test. */
export function gateTest(name: string, fn: () => unknown | Promise<unknown>, timeout?: number): void {
  it(name, fn, timeout);
}

/** A marked gate test: passes only while it is red inside its zone. */
export function markedGateTest(name: string, fn: () => unknown | Promise<unknown>, timeout?: number): void {
  it(name, async () => {
    const outcome = await runMarked(fn);
    if (outcome === "xfail") return;
    if (outcome === "xpass") throw new Error(`XPASS: marked gate test "${name}" passed; graduate it (see harness:build "Graduation").`);
    const cause = outcome.setupFailure;
    throw new Error(`Setup failure in marked gate test "${name}": ${cause instanceof Error ? cause.stack ?? cause.message : String(cause)}`);
  }, timeout);
}
