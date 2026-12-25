# 9. Issues live on GitHub; a PR lives where its repo does

Status: accepted · 2026-12-25

## What we saw

A client's code may be on the client's own GitLab, reachable only over a VPN, while the home with the specs is
the dev's own repo on GitHub. A story then spans two forges.

## Decision

- What Flywheel needs of a place that takes PRs is one small interface: look, propose, ready, and whether the dev
  may push there (`src/forge/pulls.ts`). GitHub and GitLab each implement it.
- Each member's config says where it is: `gitlab: <host>`, or nothing for GitHub. It is written down, not guessed
  from the git address, which may be an SSH alias.
- Issues, questions, answers and the label stay on GitHub, with the home.
- The client wall is asked inside both implementations, as record 5 wants.
- A GitLab that cannot be reached, as without the VPN, is waited for. It never stops a story.

The kernel does not change: it knows repos and PRs, not forges.

## Cost

GitLab's states have to be mapped to those the kernel knows, and some are a matter of judgment: a pipeline that
waits for a person to press a button counts as not finished.

## Turned down

**A home on GitLab.** It would need issues, comments, labels and a rule for whose answer counts, and nobody has asked
for it. The interface for issues can be cut the same way when somebody does.
