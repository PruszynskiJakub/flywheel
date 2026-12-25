# 10. The dev's word goes before everything else

Status: accepted · 2026-12-25

## What we saw

The comparison with Limen (`docs/process/limen-to-foundation/`) showed that the dev could not step in. Reviews on
a finished PR were not read. A live agent could not be stopped, not even by closing the issue. And a spec that was
changed after approval was taken, but the old work shipped.

## Decision

- **A wish** is a change the dev asks for: a review that requests changes, or a comment that starts with `Flywheel:`
  on the issue or a PR. The mark is needed because Flywheel posts as the dev, who cannot request changes on their
  own PR. Only people who may push to the repo are heard.
- A wish is recorded as a fact, once per comment, and becomes a **blocking finding** with an id of its own (`D1`).
  A reviewer has to say that it is met before anything ships.
- A wish and a changed spec both set what the story **wants** next. A builder is started for it before any other
  rule is asked, and the budgets start again. A wish also wakes a story that has stopped.
- **`flywheel stop`** records a stop while the run is still alive. The world ends the agent; what it finished before
  that counts. Closing the issue, or merging or closing the home's PR, ends it too. Going on costs no retry.

## Cost

One GraphQL question per open PR and issue on every pass. It has its own rate limit. On a GitLab only the mark
works: that a reviewer requests changes is not told with the comments.

## Turned down

**Any comment starts a run**, as in Limen. A question to a colleague would start a builder.

**Passing comments to the live agent.** It needs a live test of what a hook may say. A wish waits for the run to end.
