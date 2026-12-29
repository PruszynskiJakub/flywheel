# Architecture decision records

One file per decision that is costly to reverse. `docs/vision.md` says what Flywheel is for; these say
how it is built, and why not another way.

- A record is **proposed** until the maintainer accepts it, then **accepted**. An accepted record is not
  rewritten: a new one supersedes it.
- Each says what we saw, what we decided, what it costs and what we turned down.

| # | Decision | Status |
|---|---|---|
| [1](0001-start-over-keep-the-lessons.md) | Start the code over; keep the MVP as a reference | accepted |
| [2](0002-the-journal-is-the-only-state.md) | The journal is the only state | accepted |
| [3](0003-decide-by-what-is-missing.md) | Decide by what is missing, with no stored phase | accepted |
| [4](0004-effects-are-single-and-repeatable.md) | Effects are single, recorded first and repeatable | accepted |
| [5](0005-every-story-spans-repos.md) | Every story spans repos; one repo is the case of one | accepted |
| [6](0006-proof-belongs-to-a-revision.md) | Proof belongs to a revision | accepted |
| [7](0007-a-run-ends-in-one-of-four-ways.md) | A run ends in one of four ways | accepted |
| [8](0008-the-kernel-imports-nothing.md) | The kernel imports nothing; it is tested by killing it | accepted |
| [9](0009-issues-on-github-prs-where-the-repo-is.md) | Issues live on GitHub; a PR lives where its repo does | accepted |
| [10](0010-the-devs-word-goes-first.md) | The dev's word goes before everything else | accepted |
| [11](0011-agents-that-cannot-work-are-unreachable.md) | Agents that cannot work are like a forge that cannot be reached | accepted |
| [12](0012-going-on-takes-in-what-others-pushed.md) | Going on takes in what others pushed | accepted |
| [13](0013-macos-keeps-agents-from-credentials.md) | macOS keeps agents from the dev's credentials | accepted |
| [14](0014-agents-choose-from-the-devs-skills.md) | Every agent chooses from the dev's skills | accepted |
| [15](0015-a-large-spec-is-sliced-and-checked-first.md) | A large spec is sliced, and the slices are checked, before it is built | accepted |
| [16](0016-commands-run-in-a-sandbox.md) | Every command of an agent runs in a sandbox | proposed |
| [17](0017-runs-are-prepared-in-the-background.md) | Runs are prepared in the background | accepted |
| [18](0018-agents-may-run-in-pi.md) | Agents may run in pi | proposed |
