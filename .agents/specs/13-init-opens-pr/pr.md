# `flywheel init` finishes the setup

## Summary

`flywheel init` now does the whole setup of a repo. It asks only what it cannot find out, shows everything it is about to do, and after one yes makes the label, opens a PR with the setup, and adds the repo to this machine's `config.yaml`. Merging that PR is the last step. Until then `flywheel status` and `flywheel doctor` say which PR the repo waits for, and no longer call it broken.

```text
flywheel init [<path>] [<flags>]
  look       machine config → clone → GitHub → git fetch       any reason to stop comes here,
             default branch | setup PR | checkout | nothing     before the first question
  ask        public? checks, builder, reviewer, CI?            only what is not known or a flag
  preview    label, whole setup file, diff of config.yaml      → one yes, or --yes
  change     1. label
             2. branch flywheel-setup + PR                     built apart from the checkout
             3. config.yaml, origin/HEAD                       replaced in one step
                                                               a failure: what is done, what is not

src/init.ts  →  src/init/rules.ts      pure: suggestions, setup file, PR text, edit of config.yaml
                src/init/look.ts       what is there already; `status` and `doctor` use it as well
                src/init/questions.ts  the questions, behind a small interface
                src/init/init.ts       flags, preview, the changes
```

The kernel, the journal and the watch have no changes. `loadRepo` in `src/intake/config.ts`, through which the watch, `status` and `doctor` read a repo's setup, now takes the default branch at its word: without a setup file there, it no longer goes on to `main` or `master`.

## Evidence

**Before**, on `main`, `flywheel init` wrote the file into the checkout and ended with a list, and `status` called the repo broken:

```text
Left for you:
1. Look at the checks in .agents/flywheel.yaml: `bun install --frozen-lockfile`, `bun run test`.
2. If the repo has no CI, set `ci: false` there.
3. Commit .agents/flywheel.yaml and get it onto `main` on GitHub. Flywheel reads it only there.
4. Run `flywheel doctor`, and then `flywheel watch`.
```

**After**, the end of the same command, and `status` until the merge:

```text
The last step: merge https://github.com/acme/app/pull/1
Flywheel starts to work in acme/app once that is merged, and not before.

acme/app WAITS FOR ITS SETUP PR: https://github.com/acme/app/pull/1
Nothing starts there until you merge it.
```

These are transcripts of the real command, with real git and a stand-in for `gh` that keeps its state in a file:

| What | Stories |
|---|---|
| [From an empty machine to the first pass after the merge, with the PR's text](evidence/c8da5e720f03.txt) | 3, 9, 11, 19 |
| [Every question, with other answers than the suggestions](evidence/09f116e2b811.txt), and [with Enter](evidence/549eef8849a8.txt) | 4 to 9 |
| [Leaving at each question](evidence/36d4e8e3d055.txt) | 10 |
| [15 reasons to stop](evidence/8a98d91a031d.txt) | 2 |
| [Subfolder, worktree, path](evidence/25cf896b2109.txt) | 1 |
| [In the middle of other work](evidence/e2e274864455.txt) | 12 |
| [`config.yaml` with comments behind a link, and one of an odd shape](evidence/5409d86d9095.txt) | 13, 14 |
| [A failure at each change, and the runs after it](evidence/05a7b857e578.txt) | 15, 16 |
| [A colleague has set it up](evidence/034ee65dd5ea.txt), and [an old file in the checkout](evidence/96b649950a8f.txt) | 17, 18 |
| [`status` and `doctor`](evidence/675293026be9.txt), also with GitHub out of reach and with the PR closed | 20 |
| [An old `main` that has a setup, beside the default branch `trunk`](evidence/29e13ba103a2.txt): nothing starts before the merge. [Before that fix](evidence/c0b2189a0fca.txt) the repo was served by the old file | 19, 20 |
| [Without a terminal](evidence/143526869b2a.txt) | 7, 21, 22 |

`bun run check` passes. The new tests are in `test/init/`; they start the real command and need no network.

**Not proven:**

- **Nothing ran against the real GitHub.** Before merging, run the command from this branch once on a small real repo and look at the PR that it opens.
- **The look in a real terminal.** No pseudo-terminal can be opened in an agent's sandbox, so the answers came through a pipe and Ctrl-C as a signal. The same try on a real repo shows it.
- The test files that start agents or a sandbox run only in CI, among them those of the watch. `watch --once` was run by hand with `sandbox: none`.

## Look here

- **The push** in `src/init/init.ts`. It can replace a branch `flywheel-setup` that is on GitHub without a PR, and only when that branch changes nothing but the setup file. A lease on the commit that was looked at protects a later push.
- **The edit of `config.yaml`**, `addRepo` in `src/init/rules.ts`. The result is parsed, and has to equal the old config plus this one repo, or the file is left alone.

- **Which branch counts**, `loadRepo` in `src/intake/config.ts`. Only a clone whose `origin/HEAD` is missing or leads nowhere still looks at `main` and then `master`. `test/init/waiting.test.ts` holds both. It checks what a pass of the watch reads and starts no watch, as the spec asks; `watch --once` itself is in the transcript above.

Where the spec left room, I chose:

- An empty repo, and a clone that does not fetch the default branch, are reasons to stop as well.
- A setup file in an open setup PR is held to the same rules as one in the checkout: when it is wrong, or lacks `public: true` in a public repo, the command stops and names the PR.
- A setup file in the checkout that names a base without a setup, and is not the default branch, counts as wrong: it could never work after the merge.
- When the setup names no executor of this machine, the exit code is 1 also while its PR is still open.
- A setup that would hold a token, for example in a check, is refused before anything is pushed.

## Merge Danger

**Door:** two-way. Reverting brings the old command back. Setup files, PRs and entries that the new one made stay valid.
**Blast Radius:** small: `flywheel init`, and what `status` and `doctor` say about a repo without a setup file. **A repo that is served today by a setup on `main` or `master`, while its clone's `origin/HEAD` is another branch without one, is no longer served** until the setup is on the default branch. **A script that runs `flywheel init` without a terminal now needs `--yes`**, and a label that GitHub refuses now ends the command. The changelog says all three, under 0.5.0; the version in `package.json` is as it was.
