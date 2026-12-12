// Counts the model usage of every worker call made inside a metered block,
// whichever agent made it. The chapter's saved token record reads this, so a
// step whose agent does not pass its usage on (planner, state validator,
// a correction settle) is still counted.
import { AsyncLocalStorage } from "node:async_hooks";

export interface MeteredTokenUsage {
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
}

export interface TokenUsageMeter {
  /** The usage recorded so far in this block, nested blocks included. */
  current(): MeteredTokenUsage;
}

type Meter = { promptTokens: number; completionTokens: number; totalTokens: number; readonly parent?: Meter };

const storage = new AsyncLocalStorage<Meter>();

/** Runs `fn` with a new meter; usage recorded inside also counts in every enclosing meter. */
export function withTokenUsageMeter<T>(fn: (meter: TokenUsageMeter) => Promise<T>): Promise<T> {
  const meter: Meter = { promptTokens: 0, completionTokens: 0, totalTokens: 0, parent: storage.getStore() };
  const view: TokenUsageMeter = {
    current: () => ({ promptTokens: meter.promptTokens, completionTokens: meter.completionTokens, totalTokens: meter.totalTokens }),
  };
  return storage.run(meter, () => fn(view));
}

/** Adds one worker call's usage to the current meter and its parents; does nothing outside a meter. */
export function recordTokenUsage(usage: MeteredTokenUsage | undefined): void {
  if (!usage) return;
  for (let meter = storage.getStore(); meter; meter = meter.parent) {
    meter.promptTokens += usage.promptTokens;
    meter.completionTokens += usage.completionTokens;
    meter.totalTokens += usage.totalTokens;
  }
}
