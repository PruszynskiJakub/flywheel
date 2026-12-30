# Handoff

## Goal

`flywheel init` finishes the setup

## Outcome

`ready`

## Progress

Fixed R1 and R2 of review round 2.

R1: `loadRepo` (src/intake/config.ts) went on to origin/main and origin/master when the default branch had no setup file, so an old `main` with a setup was served before the setup PR was merged. Now an origin/HEAD that leads to a commit has the say: without the file there the repo is `absent`. Only a clone whose origin/HEAD is missing or dangling still tries main and master. How a named `base` is handled is as before.

Proven: reproduced R1 with the real command on the old code (evidence/c0b2189a0fca.txt), then ran the same on the new code (evidence/29e13ba103a2.txt). With default `trunk` beside a legacy `main` setup, status and doctor name the PR, `watch --once` leaves the labelled issue alone, and the first pass after the merge takes it. The same for a plain `main` repo. Stories 19 and 20 are recorded again; the other verdicts stand from the round before and were not proven again by hand, their tests pass. `bun run check` passes.

Tests: two regressions in test/init/waiting.test.ts; the one for R1 was seen to fail before the fix. The finding asked for a process test with the watch as well. The spec says that new tests start no watch, so the test runs status and doctor as processes and calls `loadRepo` the way a pass of the watch does; `watch --once` itself is in the transcript.

R2: app.txt is removed. Cause: the fake builder in test/intake/watch.test.ts and hub.test.ts takes the outer FLYWHEEL_RUN_DIR and commits `work` into the story's branch when those files are run inside a Flywheel run. That bug is on main and outside this spec, so it is not fixed here (friction noted). Do not run those two files by hand in this repo during a run. They did it again in this run; I folded those two local commits away.

Not proven: nothing ran against the real GitHub or in a real terminal. The seven test files that start agents or a sandbox are left to CI; watch and hub gave the same results here with the old and the new code, with most of their tests unable to run in this sandbox.

Risk: a repo served today by a setup on main or master, while its clone's origin/HEAD is another branch without one, is no longer served until the setup is on the default branch. pr.md and the changelog say so.

## Next action

Review the fix of R1 in src/intake/config.ts and test/init/waiting.test.ts. Before merging, the maintainer runs `flywheel init` from this branch once in a real terminal on a small real repo and looks at the PR it opens.

## Traceability

| Story | Verdict | Proof | Files |
|---|---|---|---|
| 1. As a dev, I want to run `flywheel init` in a clone or any of its subfolders, or… | pass | Run from a subfolder, a linked worktree, and with the path of the clone or a subfolder: always the root of the main clone. Ran `flywheel init --yes` in clone/src and in a linked worktree, and `flywhe… | .agents/specs/13-init-opens-pr/evidence/25cf896b2109.txt |
| 2. As a dev, I want it to stop with a clear reason before it asks me anything when… | pass | 15 reasons to stop: each says why and what to do, before any question, with exit 1 and nothing changed. Ran `flywheel init` as at a terminal with: a wrong machine config, no executors, another path, … | .agents/specs/13-init-opens-pr/evidence/8a98d91a031d.txt |
| 3. As someone new to Flywheel, I want my machine's config to be made together with… | pass | On a machine without a config, one `flywheel init` made config.yaml together with the repo's setup. Pressed Enter at each question. It wrote config.yaml with the executors strong and fast and the rep… | .agents/specs/13-init-opens-pr/evidence/c8da5e720f03.txt |
| 4. As a dev, I want it to suggest the checks from my `package.json` and let me cha… | pass | The checks are suggested from package.json, Enter takes them, and typed ones replace them. With pnpm-lock.yaml and the scripts typecheck, lint and test it suggested `pnpm install --frozen-lockfile` a… | .agents/specs/13-init-opens-pr/evidence/09f116e2b811.txt, .agents/specs/13-init-opens-pr/evidence/549eef8849a8.txt |
| 5. As a dev, I want to confirm a second time when I give no checks, so that I do n… | pass | `none` asks "Without checks a builder can finish with broken code. Go on without them? [y/N]". Enter there (no) led back to the question about checks (04-questions). `y` went on, and the preview had … | .agents/specs/13-init-opens-pr/evidence/09f116e2b811.txt, .agents/specs/13-init-opens-pr/evidence/549eef8849a8.txt |
| 6. As a dev, I want it to suggest the builder and the reviewer from the executors … | pass | With opus, sonnet and codex it suggests [opus, sonnet, codex] to build and [codex, sonnet, opus] to review; Enter takes it. Typed `opuss`: "This machine has no executor `opuss`. It has: opus, sonnet,… | .agents/specs/13-init-opens-pr/evidence/09f116e2b811.txt, .agents/specs/13-init-opens-pr/evidence/549eef8849a8.txt |
| 7. As a dev, I want to be warned when the repo is public and to have to say yes on… | pass | In a public repo the first question warns that strangers can write to the agents, and only a yes goes on. Enter ended it with "Nothing was changed.", exit 1. `y` went on and the setup file has `publi… | .agents/specs/13-init-opens-pr/evidence/09f116e2b811.txt, .agents/specs/13-init-opens-pr/evidence/143526869b2a.txt |
| 8. As a dev, I want to be asked about CI when the repo has no workflow, so that PR… | pass | Without a workflow on the default branch it asks "Should PRs wait for CI all the same? [y/N]"; Enter wrote `ci: false`. Seen in the setup file of the PR. That a repo with a workflow is not asked, and… | .agents/specs/13-init-opens-pr/evidence/09f116e2b811.txt |
| 9. As a dev, I want to see all the changes before they are made and confirm them o… | pass | The preview lists the label, the branch and PR with the whole setup file, and config.yaml as a diff (whole when new), then asks "Go ahead? [Y/n]" once. After `y` it did those things and nothing else:… | .agents/specs/13-init-opens-pr/evidence/09f116e2b811.txt, .agents/specs/13-init-opens-pr/evidence/c8da5e720f03.txt |
| 10. As a dev, I want to leave at any question with nothing changed, so that I can t… | pass | Left at each of the 7 prompts, once by ending the input and once with SIGINT (Ctrl-C), and once with a no to the preview: nothing changed. Every run said "Nothing was changed." with exit 1, and disk,… | .agents/specs/13-init-opens-pr/evidence/36d4e8e3d055.txt |
| 11. As a dev, I want the setup to arrive as a PR that explains itself, so that I an… | pass | The setup arrives as the PR "Set up Flywheel", no draft, with one commit by the dev and one file. Its text says that work starts once it is merged, what the file says about builder, reviewer, checks,… | .agents/specs/13-init-opens-pr/evidence/c8da5e720f03.txt |
| 12. As a dev, I want my files, my staged changes and my branches left as they are, … | pass | On another branch with staged, unstaged and untracked changes, everything was the same after `flywheel init --yes`. `git status`, `git diff --cached`, `git diff` and the local branches print the same… | .agents/specs/13-init-opens-pr/evidence/e2e274864455.txt |
| 13. As a dev, I want the repo added to my `config.yaml` with my comments and layout… | pass | A config.yaml with comments, four-space indents and a commented-out repo got one line more; every other line is the same. The file was a link into a dotfiles folder with mode 600: it is still that li… | .agents/specs/13-init-opens-pr/evidence/5409d86d9095.txt |
| 14. As a dev whose `config.yaml` has an unusual shape, I want the file left alone a… | pass | With `repos: [{ ... }]` in one line, config.yaml stayed byte for byte the same and the line to add was printed. The preview said that it is left alone, the label that was missing was still made, and … | .agents/specs/13-init-opens-pr/evidence/5409d86d9095.txt |
| 15. As a dev, I want to be told what was done and what was not when a step fails, s… | pass | A failure at the label, at the PR and at config.yaml each printed the reason, "Done: ..." and "Not done: ...", and that it can be run again, exit 1. GitHub refused the label, then the PR after its br… | .agents/specs/13-init-opens-pr/evidence/05a7b857e578.txt |
| 16. As a dev, I want to run the command again and have it do only what is missing, … | pass | After each failure another run did only the rest, and one PR was there in the end. The fourth run added only the entry to config.yaml. The fifth, without `--yes`, said that everything is in place, ch… | .agents/specs/13-init-opens-pr/evidence/05a7b857e578.txt |
| 17. As a dev, I want a repo that a colleague has already set up to be added on my m… | pass | With the setup on the default branch it asked only "Go ahead?", made the label that the file names (`robots`) and added the repo to config.yaml; no branch and no PR. On a machine whose executors have… | .agents/specs/13-init-opens-pr/evidence/034ee65dd5ea.txt |
| 18. As a dev who has a setup file from an earlier `flywheel init` that was never pu… | pass | An untracked .agents/flywheel.yaml in the checkout was used: no question about the setup, and the PR carries it with its comments. The preview said "as it is in your checkout" with the path. The file… | .agents/specs/13-init-opens-pr/evidence/96b649950a8f.txt |
| 19. As a dev, I want Flywheel to start in the repo once I merge the setup PR, and n… | pass | `flywheel watch --once` left a labelled issue alone until the setup PR was merged, also with an old `main` that still has a setup file. Default branch `trunk` without a setup, a branch `main` with on… | .agents/specs/13-init-opens-pr/evidence/29e13ba103a2.txt, .agents/specs/13-init-opens-pr/evidence/c0b2189a0fca.txt |
| 20. As a dev, I want `flywheel status` and `flywheel doctor` to say that a repo is … | pass | With the setup PR open, `status` says "acme/app WAITS FOR ITS SETUP PR: <link>" and `doctor` shows a `note` with the link, exit 0, also with an old `main` that still has a setup file. Ran both with t… | .agents/specs/13-init-opens-pr/evidence/29e13ba103a2.txt, .agents/specs/13-init-opens-pr/evidence/675293026be9.txt |
| 21. As an agent or a script, I want to give every answer as a flag, so that I can r… | pass | Without a terminal, `flywheel init --public --check 'npm ci' --check 'npm test' --builder sonnet --reviewer opus,sonnet --ci --yes` did it all, exit 0. The setup file in the PR has each of these answ… | .agents/specs/13-init-opens-pr/evidence/143526869b2a.txt |
| 22. As an agent or a script, I want to be told which flag is missing when a choice … | pass | Without a terminal, in a public repo without package.json, it named `--public` and `--check`/`--no-checks`, exit 1; with those given it printed the preview and named `--yes`, exit 1. Disk, git and Gi… | .agents/specs/13-init-opens-pr/evidence/143526869b2a.txt |

---

Written by Flywheel from run `5-builder`.
