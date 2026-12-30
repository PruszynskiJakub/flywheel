# 02: Every answer can be given as a flag

**What to build:** A script or an agent runs `flywheel init` without a terminal and gives any answer as a flag. What it does not say is taken from the suggestions. Where a choice may not be made for the dev, the command ends with a message that names the flag to add.

**User stories:** 21, 22; 4, 5, 6, 7 and 8 as far as they go without questions.

**Blocked by:** 01.

**Status:** ready-for-agent

- [ ] `--check` (several times), `--no-checks`, `--builder`, `--reviewer`, `--ci`, `--no-ci`, `--public` and `--yes` work as in the spec's table, and each answer is seen in the setup file of the PR.
- [ ] The suggested checks: the install command for each lockfile first, then the scripts; a script called `check` is taken alone in place of `typecheck`, `lint` and `test`. They come from the `package.json` and the lockfile on the fetched default branch, not from the checkout. No check is ever run.
- [ ] The suggested roles for one, two and three executors: all in the order of the machine config for the builder, reversed for the reviewer. With only one, the command says that the same model will build and review.
- [ ] Without a terminal, no checks to suggest, a public repo without `--public`, and a missing `--yes` each end the command with a message that names the flag that is missing, nothing changed, exit code 1. For `--yes` the preview is printed.
- [ ] `--public` in a public repo puts `public: true` in the file. `--no-checks` is itself the second yes and makes a file without checks.
- [ ] Flags that contradict each other (`--check` with `--no-checks`, `--ci` with `--no-ci`), unknown flags, a flag without its value, and an unknown executor name are errors before anything is changed. The one about the executor lists the names there are.
- [ ] `flywheel --help` shows the flags.

**Notes**

- Seam 2 covers the suggestions for each lockfile and mix of scripts, and the roles. Seam 1 covers the exceptions and the errors.
