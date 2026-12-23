# 6. Proof belongs to a revision

Status: accepted · 2026-12-23

## What we saw

An approval, a green CI and a set of evidence are each about one exact state of the code. The MVP keeps
`approvedSha` and then compares diffs to allow for the commits Flywheel itself adds after it (`review.md`,
`handoffs.md`). The hub needed a digest of every head on top.

## Decision

A **revision** has two parts:

- `heads`: the commit of each repo the story changes. This is what is pushed, and what CI is about.
- `content`: a digest of the work itself, leaving out the files that only code writes. This is what a
  review is about.

Every `ready` and every review carries the revision it is about. A review clears the work only when its
`content` equals the builder's. CI counts only for the head Flywheel pushed. A PR that stays at some other
head stops the story, because someone else has pushed.

## Cost

Git has to compute the digest over trees with some paths left out, the same way every time.

## Turned down

**Keep Flywheel's files off the story branch.** Simpler to compare, but the vision wants them in the repo
after the merge.
