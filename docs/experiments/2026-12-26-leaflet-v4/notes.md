# Lab notes (UTC)

What happened, what Claude did in the owner's place, and complaints. Raw material for the report.

- 23:39 Repo `leaflet-v4` created, private. The first commit is by hand: README, AGENTS.md, Flywheel's config, the official shadcn skill.
- 23:40 Claude Code asked whether to trust the new folder. Not answered with yes: that is the owner's setting. The interviewer runs from the flywheel folder instead.
- 23:41 Interview 1, ten questions. Its answers are Claude's, from v1 to v3. Guessed: "fewer than 40 plants", a self-hosted server.
- 23:46 The owner's change to spec 1: half-typed text must not become a species.
- 23:47:08 Issue 1 labelled. 23:47:37 taken.
- 23:48 Interviews 2 to 4 start side by side, forks of the first. Specs are written after issue 1 has merged.

## Complaints

1. **An agent printed a client's registry credential into its log.** The first builder looked at `~/.npmrc` with a filter that dropped lines with "token"; the line with `_auth` stayed. Nothing in Flywheel keeps agents away from the dev's credentials. (Flywheel, serious)
2. `watch` writes `watch.log` itself and prints the same: piping it to that file doubles every line. (My mistake)
- Guessed in interview 4: the owner has an iPhone and adds photos mostly from it.

## Issue 1

- 00:12 PR 8 ready, 25 minutes after the label. Builder 17 min, reviewer 4 min, CI green the first time.
- 00:15 Claude used the app as the owner. Found: Escape empties the Room field (missed by the builder's 51 browser tests and the reviewer). Asked for that and the review's two non-blocking notes on the PR.
- 00:13:25 The request. 00:13:32 a builder on it.
- 00:23:56 Ready again: 10.5 min for the three changes, builder 4 min, reviewer 3 min, the rest CI. Checked in the running app: all three done. 00:24:37 merged.

## Issues 2 to 4

- 00:14 to 00:17 The three specs, written side by side against the branch of issue 1. The interviewers read each other's drafts and drew the borders. Two of the three found that Drizzle silently skips a migration with an older timestamp.
- The owner's change to spec 4: photos take the leaf's rounded square, not a circle.
- 00:25 All three labelled at once.
- 00:25:32 to 00:25:42 All three taken, 42 to 52 s after the label. For half a minute `status` said nothing about them: a labelled issue that is not taken yet is invisible.
- 00:26 to 00:28 Interviews 5 to 7, four questions each. Choices made for the owner: fertilising is independent of watering, one row per plant on Today; no "Notes only" switch; no winter pause; the tip below the list.
- 00:46 to 01:08 CI failed on all three PRs, each time only browser tests that are too slow on GitHub's runner. The reviewers had approved all three.
- 01:14 Care cards (PR 10) ready, 49 min after the label.

3. **A repair builder is not told why CI failed.** It gets the check's name ("test") and may not read the log (`gh run view` is refused). The photos builder rebuilt a slow machine with `taskpolicy -b` to find out what two lines of the log say. (Flywheel, costs the most time)
- 01:16 Care cards tried as the owner and all 20 read. Asked for the two text corrections that the reviewer had found and called non-blocking.
- 01:25 Care cards ready again, 10 min after the request. 01:26 merged; watching how watering and photos take it in.
- 01:14 to 01:27 Load on the Mac about 20 (14 is normal for three stories with browser tests): checks and reviews take two to three times as long.

3b. All three repair builders asked for the same thing in their friction notes: the failed job's log in the run folder. 26, 18 and 10 minutes went into rebuilding what the log says.
4. **An agent starts what it wants on the dev's machine.** The watering builder started Docker Desktop, built images and ran up to three containers. It stopped Docker again. Nothing asks, limits or records it. (Flywheel)
- 01:28 to 01:36 Watering and photos took in the care cards: conflicts resolved by a builder each, 5 and 7 min, then reviewed again. No question to the owner.
- 01:41 Photos (PR 9) ready, 77 min after the label, of which 27 min was guessing at CI. Tried on the data of an earlier session with a turned phone photo that carried a location: upright, location gone, old data kept. 01:42 merged.
- 01:42 to 01:46 Specs 5 to 7 written side by side, against main and the watering branch, with a paragraph on what CI had taught.
- 02:01 Watering (PR 11) ready, 96 min after the label: 5 builder and 5 reviewer runs (first build, a double-tap bug found in review, CI red, care cards merged in, photos merged in). Tried on the data of the earlier sessions. 02:02:10 merged.

## Issues 5 to 7

- 02:02:18 All three labelled at once.

5. **Flywheel's own skills are dead weight.** In the first 26 runs no skill was called. The four first builders read shadcn's rules as plain files; nobody opened Flywheel's `code-review` or `open-pr`. The reviewer's prompt does that work already. (Flywheel)
6. Each story that merges makes the others take it in: a builder and a reviewer run for each, and a whole CI run. Watering paid that twice. (Price of side by side)
7. CI grew from 3 to 7.5 minutes with the browser tests, and Flywheel's `finish` runs the same tests on the Mac before. (App and Flywheel)
- 02:29:55 History (PR 12) ready, 02:31:00 fertilising (PR 14), 02:31:36 the tip (PR 13): 28 to 30 min after the label, each with one builder and one reviewer run and green CI at the first try. The paragraph on what CI had taught, in the specs, is the likely reason; the first wave failed 3 of 3.
- 02:31 History tried: works, but every watering had a heading of its own; the interview had agreed on a single small line. Lost between the interview and the spec, so builder and reviewer could not know. Change asked for on the PR.
- 02:32 My own mistake: I tried fertilising on data that history's branch had migrated. Drizzle skipped the older migration without a word and the plant page answered 500. This is the trap the specs warn about, seen for real. With clean data all was right.
- 02:33 Fertilising and the tip tried: no complaints. Fertilising merged first (02:33:36); the other two must take it in.

8. **A decision can get lost between the interview and the spec**, and nothing after that can notice: the builder and the reviewer see only the spec. (Interview and spec)
9. A branch with an older migration than the database's is skipped silently by Drizzle. Whoever tries several branches on one data folder gets a broken app. (App)
- 02:48 History's reviewer found the change done, and blocked all the same: main had moved to include fertilising, it had tried the merge in a scratch clone and named the five steps needed. The builder followed them in 6 min. Nobody had asked the reviewer to look at that.
- 03:02:25 The tip ready again (28 min after fertilising merged: builder 6 min, reviewer 13.5 min, CI 8.5 min). 03:03:35 merged. History has to take it in as well.
- 03:21:56 History ready with the tip taken in (builder 5 min, reviewer 3 min, CI 9.5 min). All seven features tried together on data that went through every upgrade: every screen answers, no console errors, nothing scrolls sideways. 03:22:42 merged. All seven issues done.
