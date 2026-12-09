import { Command } from "commander";
import { launchTui } from "../tui/app.js";
import { chatRefusedAt } from "../claude-code-guards.js";

export interface TuiCommandHooks {
  readonly launchTui?: (projectRoot: string) => Promise<void> | void;
}

export function createTuiCommand(hooks: TuiCommandHooks = {}): Command {
  return new Command("tui")
    .description("Open the InkOS project workspace TUI")
    .action(async () => {
      if (await chatRefusedAt(process.cwd())) return;
      if (hooks.launchTui) {
        await hooks.launchTui(process.cwd());
        return;
      }
      await launchTui(process.cwd());
    });
}
