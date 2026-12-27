# 17. Runs are prepared in the background

Status: accepted · 2026-12-27 · adds a third answer to [record 4](0004-effects-are-single-and-repeatable.md)

## What we saw

One pass of the watch moves the stories on one after another, and starting a run is part of it: clone, fetch, check out,
merge. In a trial, a start that took three seconds held the next story up for three seconds. A first clone may take
30 minutes. Until it ends, `flywheel stop` does nothing, no agent is ended at its time limit, and no PR is looked at.

## Decision

- **An effect may answer "not yet".** Nothing is recorded then. The effect stays pending, and the next pass carries it out
  again, as after a crash. Only starting a run answers so. The other effects stay as they are.
- **The watch prepares a run beside its passes**, from the first git command to the start of the agent. A pass begins the
  work, or asks how it stands: under way, done, or failed. Failures sort into unreachable and refused as before.
- **What is under way is kept in memory only.** The journal stays the only state. A watch that starts again finds the run
  pending and begins its preparation again. A clone that was cut off starts from nothing.
- **A run that is being prepared takes one of the places for agents**, so no more than `cap` are prepared at once.
- **One at a time clones a repo or fetches into its clone.** Others that need the same wait. Taking in new issues of a home
  is left to the next pass when its clone is in use.
- **An agent's clock starts when it is launched**, which is when its effect is recorded as done. Until then the run says
  nothing about whether agents can work.
- **A stop ends the preparation**, and is looked at once more right before the agent is launched. So does the end of the
  watch. A clone that is being made is cut off. A fetch is left to end by itself, as cutting it off leaves lock files in
  the clone. Short work in the story's folder is waited for. `watch --once` waits for what it began.
- `status` says that a run is being prepared, and for how long. It is not told as something out of reach.

## What was tried

On a copy of the kernel, with a simulated world in which each run needs some more passes before it starts:

- The test that kills the watch at every write still passes: nothing is done twice.
- Without the rule on the agent's clock, a run in preparation counted as proof that agents work. With an expired login, 24
  agents were started where the test allows fewer than 16. With the rule the test passes.
- Two clones of one new repo at the same time, made as Flywheel makes them, both failed: each removes the other's folder.
- A program that the watch has started goes on when the watch ends. Today a new watch could meet the git of the old one.

And with real git:

- Two fetches of the same changed branches into one clone at the same time: one of them failed in 30 of 30 rounds.
- Of 29 fetches that were asked to stop, 3 left lock files. Of 27 that were killed, 10 did.

## Cost

- The watch does two things at once, which it never did. The rules above on clones and stopping are there for that, and
  each needs a test.
- `prepare` must be safe to cut off at any point, not only to repeat. Folders are made next door and then moved.
- A slow clone takes a place that an agent could have had. With `cap: 1` the other stories still wait for new agents, but
  their PRs, questions and stops are looked after.
- Pushes, and bringing commits over from a story's clone, still hold up a pass. They are cut off after 5 and 10 minutes.

## Turned down

**Only longer time limits.** A large repo gets through, but everything else waits for longer.

**Every story moved on at the same time.** It would also speed up the looks at the forges. But then every effect and the
count of places have to stand it, for a wait that only the start of a run makes long.

**A process of its own for each preparation**, as agents have. A clone would survive a new start of the watch. It needs
files that say how it stands, and care for processes left over, to save a clone that is made once for each repo.

**A new fact in the journal, "preparing".** It would be a second record of what the pending effect says already, and an
older Flywheel could not read the story.
