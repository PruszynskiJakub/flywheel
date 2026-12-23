# 8. The kernel imports nothing; it is tested by killing it

Status: accepted · 2026-12-23

## What we saw

The MVP's core takes its dependencies as ports, which worked well. But the ports are wide (`Git` alone has
over twenty methods), so its fakes are large, and no test covers a crash halfway.

## Decision

- `src/kernel/` holds facts, the fold, `decide` and `tick`. It imports nothing outside itself but Node's
  deep-equal. Two ports lead out: `Journal` (stories, read, append) and `World` (observe, perform).
- Everything else depends on the kernel, never the other way round.
- The kernel is tested against a simulated world with agents, forges and a person who merges. The main test
  kills the watch at every write to the journal, before and after it, and expects the same result outside
  with nothing done twice.
- Adapters are tested against the real tool where it is cheap (git, files) and recorded output where it is
  not (`gh`, `claude`). Each effect gets one test that carries it out twice.
- Bun and strict TypeScript, no runtime dependency in the kernel.

## Cost

The simulation proves the kernel, not GitHub. It assumes effects are safe to repeat; the adapter tests have
to show that they are.
