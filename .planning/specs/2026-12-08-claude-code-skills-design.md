# InkOS on Claude Code skills: design

_Status: brainstorm in progress, not approved._

## Goal (verbatim)

Original request (project topic, as typed, voice-transcribed):

> Rewards the project inkos which is an agentic novel writing engine so that it works with clot code, skills and not external cell i calls.

Request for this brainstorm (thread, 2026-12-08):

> Those sound like exactly the questions I would like to brainstorm with, well, the Harness brainstorm skill. So spawn a session with that, please.

The questions it refers to: MCP server vs CLI subcommands for the prepare/submit host; what happens to image generation; whether Studio, the daemon and upstream merges stay (see `.planning/initial-assessment.md`).

Asked: "Why do you want this? What would you notice day to day that's better once InkOS runs on Claude Code instead of its own API calls?"

> The main thing is actually just cost saving, because I don't want to use the extension for Pi that routes traffic not to the API but through the subscription, because that, as far as I understand it, is against Anthropic's terms of service. So I'd rather redesign this project slightly, or a bit more than slightly, to be able to utilize its amazing features without breaking either Claude's or Anthropic's terms of service, or paying a lot through the API usage.

Asked: "I'm treating 'Claude does the thinking interactively, and InkOS never holds a key or calls a model' as the bar. Does that match your intent?" (with three consequences: usage limits, unattended runs, images)

> So 1 usage limits, yes, in parts. I do have an ultra plan, so I would assume that usage is not extreme, but that would be something to monitor. And optimize if we realize that usage is very hard. If it's cheap, i.e. simple, to outsource things to a sub-agent, then sure, saving tokens or saving money is always welcome. For 2, I've read the terms of service again and had another agent check them precisely for this edge case. So using Claude -p is explicitly allowed with the subscription. The edge case is unattended because the terms of service explicitly allow the usage of the subscription for normal use. Now, a lot of attorneys could debate what normal means, but I would err on the side of caution and throw out the unattended part. So me starting something actively is perfectly fine. A daemon in the background running lots of things would not be fine. I would say me starting something and then a cascade happening in the background, so basically like spawn a planner, then a reviewer, then a build, is fine. Then number 3, that can actually go through Gemini, because I also have a pro subscription for Gemini, and as far as I know, Gemini is quite capable of generating images, albeit I'm not huge into images, so that is not an absolute must for now. Which somewhat narrows down your take, because you said Claude does the thinking interactively and IncoOS never holds a key or calls a model for Claude. It might hold keys and make calls for Gemini. As far as I know, calling anti-gravity via CLI is also perfectly allowed. But generating briefs would also, I guess, be fine. Again, I'm not huge into images, so yeah.

## Decisions so far (to be folded into Design)

- Approach: **A, Claude Code as InkOS's model** (`claude -p` per worker step behind a new `claude-code` provider). Operator: "A".
- Q1 chat front ends (`inkos agent`, `interact`, TUI, Studio chat): drop (disable, code stays). Operator: "drop".
- Q2 existing HTTP providers stay, `claude-code` default. Operator: "yes - for instance for calling Gemini or cortex or local models".
- Q3 daemon disabled; `auto` and `write next --count N` stay. Operator: "agreed".
- Q4 images untouched, outside this build. Operator: "yes".
- Q5 stay mergeable with upstream Narcooo/inkos: new code in new files, small edits elsewhere. Operator: "doesnt cost much, so yes".
- Claude's calls: usage/cost from `claude -p` JSON output into `tokenUsage`; per-step model via existing `modelOverrides`.
