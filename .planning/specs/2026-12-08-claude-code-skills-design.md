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
