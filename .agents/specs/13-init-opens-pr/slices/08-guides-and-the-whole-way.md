# 08: The guides describe the command, and following them ends in a repo that is served

**What to build:** Somebody new follows the README: one command, one PR to merge, and Flywheel works in the repo. The documents describe the command as it is now, and the whole way from an empty machine to the first pass after the merge is watched once.

**User stories:** 19; 3 from end to end.

**Blocked by:** 01, 02, 03, 04, 05, 06, 07.

**Status:** ready-for-agent

- [ ] The whole way, watched with the real commands, a local origin and the stand-in for `gh`: `flywheel init` on an empty machine; `flywheel watch --once` before the merge starts nothing in the repo; the setup branch is merged on the origin; the next `flywheel watch --once`, with nobody fetching by hand, reads the setup file, and `status` shows the repo as served.
- [ ] The same shows that an issue with the label is not taken before the merge and is looked at after it. An issue without a spec is enough: the comment that asks for the spec is the sign, and no agent has to start.
- [ ] The README has no step any more in which the dev commits the setup file by hand. It names the flags for scripts, or where to find them.
- [ ] The guide to configuration says who writes which file, and what `init` leaves out because it is a default. The guide to trouble and the architecture document match what the command does, and the architecture's build order no longer lists the setup PR as missing.
- [ ] The usage text names `<path>` and all flags.
- [ ] The changelog has the change under a heading for the next version, and says that a run without a terminal now needs `--yes`. The version in `package.json` stays: a release is out of scope.
- [ ] Every example in the documents that shows a command or a setup file was tried, or is read by a test.
- [ ] `git diff` against the default branch shows no change in the kernel, the journal or the watch.

**Notes**

- `flywheel watch --once` runs in an agent's sandbox on macOS when the machine config says `sandbox: none`. That is for the proof. The committed tests start no watch.
- A literal `git push` in a command is refused to agents, also to a local folder. Make the merge on the local origin with a script or from the test fixtures.
- The try on a real repo is the maintainer's, before the merge. `pr.md` reminds them of it.
