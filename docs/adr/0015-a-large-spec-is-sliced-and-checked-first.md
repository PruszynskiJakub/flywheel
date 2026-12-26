# 15. A large spec is sliced, and the slices are checked, before it is built

Status: accepted · 2026-12-26

## What we saw

A builder got a spec of 12 user stories, and with it `to-slices` and `implement-spec`, whose descriptions say to load them
before building such a spec. It loaded neither and said nothing of size. Its prompt gave it another way to work, and the
last line it read was to build all 12 stories. It handed over after 8 minutes without tests, sure that its time was nearly
up; more than 80 minutes were left. The story took three builders before its first approval.

## Decision

- A first run begins by judging the size of the spec, and says how it judged in its summary. The builder decides: no
  number of stories or files in code does.
- A builder may finish `sliced`: the spec is cut into files in `slices/`, in the spec folder, and nothing is built. Code
  refuses it with fewer than two slices, or when anything outside the spec folder has changed.
- A reviewer then checks the slices against the spec. Blocking findings go back to a builder, as they do for code, and
  count toward the same limits.
- When none is left, a fresh builder builds from the slices. Its work is reviewed whole: a round about slices is no round
  about code.
- This adds no phase ([record 3](0003-decide-by-what-is-missing.md)). What is missing after `sliced` is a review, and after
  that the work.
- Neither prompt names a skill ([record 14](0014-agents-choose-from-the-devs-skills.md)).
- Agents are told every five minutes how much time is left, with a tool's result.

## What it did

The same spec from the same commit, on Opus 5.6 and Sonnet 5.6: one run cut it into six slices, a review found a gap in them,
one run built them, and the code was approved in its first review. Four runs and 40 minutes of work, against five runs
and 47 minutes for the build without slices, which had four blocking findings. That one was begun on Opus 5.5, so the
difference is not slicing's alone. The builder did not give the slices to subagents: each stood on the one before, it said.

## Cost

- Two more runs before there is any code, for a large spec.
- The builder may judge badly. Its reason is in the handoff, on the issue, so that this can be seen.
- Building from slices may start several subagents. Flywheel holds back runs, not subagents; the message asks for at most
  two at a time, and nothing enforces it.
- The slices are merged with the work, as the rest of the spec folder is.

## Turned down

**A size limit in code**, such as eight stories. Stories differ too much, and a small one may be the risky one.

**A planner role.** It would be a builder that does not build.

**The dev approves the slices.** The run would wait for a person at its start. The spec is what the dev has approved.
