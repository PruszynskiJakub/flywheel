# 4. Effects are single, recorded first and repeatable

Status: accepted · 2026-12-23

## What we saw

`readyPr` in the MVP updates a body, posts comments, marks the PR ready, removes a worktree, releases a
lock and removes a label. When the third fails, a flag has to remember the first two. And a network that
is down looks much like a step that failed, though the vision says it never counts as one.

## Decision

An **effect** is one operation on the outside world, with a key naming the result it wants
(`push:api:<sha>`). The watch records that it intends it, carries it out, then records done or failed.

- After a crash the watch finds an intention with no result and carries it out again. So every effect must
  be **safe to repeat**: a comment holds its key in the hidden marker and is looked for first; a PR is found
  by its branch; a run is started only if its id is not already running.
- Failures come in two kinds. **Unreachable** (network, VPN, expired login) waits and tries again for as
  long as it takes, and costs nothing. **Refused** (the other side said no) stops the story after three.
- Time spent unreachable does not run out any clock on CI.

## Cost

Looking before writing costs an extra API call on each write. Adapters must sort their errors into the two
kinds; an unknown error counts as refused, so that a person hears of it.

## Turned down

**Never repeat, ask the dev after a crash.** Safe, but closing a laptop would then need a person.
