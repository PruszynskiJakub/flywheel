# 01: On a new machine, one command opens the setup PR

**What to build:** In a clone of a private repo that has nothing of Flywheel yet, on a machine without a config, `flywheel init --yes` (with `--check` as today) prints the preview, makes the label, opens the PR "Set up Flywheel" with one commit and one file, writes the machine's config with the repo in it, and ends with the PR's link and what comes next. The checkout is not touched. Without `--yes` it prints the same preview, names the flag and changes nothing.

This is the narrow path through all the parts: the rules, the look, the preview, the three changes in their order, the end of the command, and seam 1 of the Testing Decisions with its stand-in for `gh`. The later slices widen it.

**User stories:** 3, 11, 12; 9 for the preview; 22 for `--yes`.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] The real command, run as a process on a new machine, leaves: the label on GitHub; the branch `flywheel-setup` on `origin`, one commit above the default branch, by the dev's git identity, with only `.agents/flywheel.yaml`; one open PR to the default branch that is not a draft; a `config.yaml` with today's two executors and this repo. Exit code 0.
- [ ] The PR's text says what the spec lists under "The preview and the changes": work starts once it is merged, the choices in the file, how a first story starts, that more settings exist, and links to the guides that work from a PR in another repo.
- [ ] The setup file has the short form of the spec: one comment line, `roles`, `checks`, and otherwise only what differs from the defaults. It is read back with `parseRepo` and must give the same answers before it is used. Seam 2 covers this for each combination of answers.
- [ ] Without a workflow on the default branch the file says `ci: false`; with one it says nothing about CI.
- [ ] The preview shows the label, the whole file with the branch and the PR, and the whole new machine config, before anything is changed.
- [ ] A checkout on another branch with staged, unstaged and untracked files is exactly the same afterwards: files, index, current branch, and all local branches.
- [ ] The last lines give the PR's link, say that merging it is the last step, and say so when no watch is running.
- [ ] Without `--yes`: the preview, a message that names `--yes`, nothing changed on disk, in git or on GitHub, exit code 1.
- [ ] A new machine config and a clone whose `origin/HEAD` does not point to the default branch: it does afterwards.

**Safe until later slices are done**

- A public repo is refused, with nothing changed (slice 02 adds `--public`).
- A setup file on the default branch or in the checkout, or an open setup PR, ends the command with a message and nothing changed (slice 04 goes on from there).
- A `config.yaml` that is there and lacks the repo is left alone; the lines to add are printed and the exit code is 1 (slice 05 edits it). That is the spec's own way out for a file of unusual shape, so it stays.

**Notes**

- The stand-in for `gh` keeps its state in a file, because each call is a process. It has to answer what the later slices ask as well: `archived`, `permissions`, `private`, a refusal of one kind of write, and being out of reach. The origin of the fixture is a local folder behind an `insteadOf` rule, and `remote.origin.url` stays the address on GitHub.
- The question "is there an open setup PR" is asked by slices 04 and 07 as well: from this branch, of the same repo, to its default branch. The existing way to propose a PR does not fit: it opens drafts, overwrites the text of an open PR, and does not look at where the PR comes from or goes to.
- The config module tells a repo without a setup file apart from one whose file is wrong. Slices 04 and 07 use that.
- The wrapper around git gives commands neither input nor an index of their own, and trims what they print. Building the commit away from the checkout needs some of that.
- The new test files start no agents and no watch, and are separate from those that do, so that they run in an agent's sandbox.
