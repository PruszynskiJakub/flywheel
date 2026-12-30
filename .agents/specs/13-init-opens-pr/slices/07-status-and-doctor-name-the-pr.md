# 07: `status` and `doctor` say that a repo waits for its setup PR

**What to build:** After `flywheel init` and before the merge, `flywheel status` and `flywheel doctor` say that the repo waits for its setup PR, with the link, and do not call it broken.

**User stories:** 20.

**Blocked by:** 01.

**Status:** ready-for-agent

- [ ] With the setup PR open and no setup file on the default branch, `status` says that the repo waits for its setup PR, with the link, and does not say that its config is broken.
- [ ] `doctor` shows the same as a `note`. When nothing else is wrong its exit code is 0.
- [ ] Without an open setup PR both say what they say today, and that `flywheel init` sets the repo up.
- [ ] A PR from a fork with that branch name does not count.
- [ ] A setup file that is there and wrong is still told as broken, also with a setup PR open, and GitHub is not asked for a PR.
- [ ] With GitHub out of reach both say what they say today, and `status` still does not take longer than its own limit for GitHub.
- [ ] After the merge and a fetch both show the repo as any other.
- [ ] Nothing about this is stored, and the kernel, the journal and the watch have no changes.
- [ ] The guide to trouble says what to do about both messages.

**Notes**

- `doctor` runs `claude --version`, looks at the sandbox and asks who is signed in. For the test it needs a stand-in under `bins.claude`, and `sandbox: none`, or it fails for reasons of its own within an agent's sandbox.
