# 18. Agents may run in pi

Status: proposed · 2026-12-29

## What we saw

Builder and reviewer both ran in Claude Code, so a model of the same family judged the work. The dev has a Codex
subscription too, which pi can use.

## Decision

- An executor may say `harness: pi`, for either role, with a model as pi names it:
  `codex: { harness: pi, model: openai-codex/gpt-6.1-sol, thinking: high }`. Nothing else in the config is new.
- **The same limits hold.** An extension of Flywheel's (`src/run/pi-extension.ts`) puts every tool call before the same guard and
  every command line into the same sandbox. When it cannot be loaded, pi does not start. When the guard fails, the call is refused.
- **The guard sees the path that pi will open.** pi reads `~`, `@` and `file://` in a path, and looks for similar names when a
  file is not there. The extension resolves the path first, and refuses a file that is not there.
- **The same tools hand the work in**: the MCP server `flywheel`, and the servers of the repos as the base has them.
- The extension writes `agent.log` in the form Claude Code gives it, so nothing that reads it had to change.

## Cost

- The code under review goes to that model's provider as well. Each repo's config names its executors, so it is chosen there.
- All agents still count as sharing one login ([record 11](0011-agents-that-cannot-work-are-unreachable.md)): when Codex's limit
  is used up, builders in Claude Code wait too.
- Flywheel does not check that the reviewer is of another family. It takes the first of the reviewer's executors that is not the
  builder's, so the order in the config decides.
- pi has no background commands and no subagents. A server is started, used and stopped in one command.
- pi's own `settings.json` counts, and the servers in the dev's `~/.pi/agent/mcp.json` are started. The agent cannot call them.
- `personal: true` changes nothing for pi.
- With `sandbox: none` only the guard keeps the agent from pi's login, as pi itself has to read it.
- Tried on macOS with pi 1.5.2: two small stories on a local repo, and one on a real Next.js app, where Codex reviewed what Claude
  had built and tried it in a browser. A long story, a builder in pi on a real app and a resumed session are not tried. An update
  of pi may change what the extension relies on.

## Turned down

**The `codex` program itself.** It would be a third way to hold tools and commands. pi covers Codex and other providers with one.
