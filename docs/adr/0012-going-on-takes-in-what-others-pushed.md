# 12. Going on takes in what others pushed

Status: accepted · 2026-12-25

## What we saw

Record 6 stops a story when its PR stays at a commit that Flywheel did not push. That is right: nobody has reviewed
that commit. But `flywheel run` could not get past it. The story stopped again after ten minutes, and merging or
closing by hand was the only way out.

## Decision

- The stop stays. It is the moment at which the dev hears of the push.
- When the dev says to go on and a PR is at a commit that no push of ours made, the story **wants** a builder (record 10).
  Code merges the pushed commits into the story branch, and the builder is told which they are and to keep them.
- A review follows as after any builder, and the push is no more than a step forward from theirs.
- A builder for a wish or a changed spec takes such commits in as well: the dev has just spoken there too.
- Which commits are ours is read from the pushes in the journal. Nothing new is stored.

## Cost

A builder run, also when the commit is only a fixed typo. A push made before the story has a PR is not recognised, and
stops the story when Flywheel's own push is refused.

## Turned down

**Only a review of the pushed commit**, as in Limen. It is cheaper, but conflicts, failing checks and a PR text that is
no longer true all need a builder.

**Taking commits in without a word.** A colleague's push by mistake would become part of the work.
