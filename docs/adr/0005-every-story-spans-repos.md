# 5. Every story spans repos; one repo is the case of one

Status: accepted · 2026-12-23

## What we saw

The vision says one repo is a home whose only member is itself. The MVP branches on `isHub` instead, and
the bugs fixed after the hub landed were rules that the one-repo path had and the hub path lacked, such as
repairing the home PR.

## Decision

A story holds a list of repos, each with a name, `access` (`changes` or `reads`), `after` (the repos whose
PRs must merge before this one is marked ready) and `ci` (whether it needs green CI).

- One repo: `home`, changes, after nothing, needs CI.
- A hub: its members, and `home`, which comes after all of them and needs no CI.

Kernel code never asks which of the two it has. The home is the repo that holds the issue; its PR merging
or closing ends the story.

The client wall belongs to the adapter that writes to a member's forge, where no caller can go round it.

## Cost

Even the simplest story carries a list.

## Turned down

**Holding members back by the spec's merge order.** `after` could do it, but it would keep one member's PR
from its reviewers until another has merged. The order is told to people in the PR text, not enforced.
