# 3. Decide by what is missing, with no stored phase

Status: accepted · 2026-12-23

## What we saw

The vision rules out graphs and workflow definitions. The MVP has no graph file, yet its ten phases and
the moves between them are one. Each special case added a phase or a flag: `pushing` exists only to
resume a stopped CI wait.

## Decision

`decide(story, now)` is one pure function. It asks what is still missing between here and a merged PR, and
the first missing thing wins: finish what was started, tell the issue what happened, get the work built,
cleared, pushed, proposed, green, ready, merged. It answers with one of: **do** this effect, **wait** for
that, **stop** for the dev, or it is **over**.

There is no phase to get out of step. A repair is not a mode: a conflict means the work is not mergeable,
so a builder is what is missing. Going on after a stop needs no special path either: the same question is
asked again with fresh budgets.

A phase shown to people is worked out from the decision (`wait.for`).

## Cost

The order of the rules carries meaning, so a change to it needs a test. "How did it get here?" is answered
by the journal, not by a field.

## Turned down

**A state machine library.** It makes the graph explicit, which is the thing we do not want to maintain.
