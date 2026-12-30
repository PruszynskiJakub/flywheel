# `flywheel init` finishes the setup

## Problem Statement

`flywheel init` writes the setup of a repo into my checkout and then gives me a list of things to do: look at the checks, say whether strangers and CI are fine, commit the file, get it onto the default branch, and add a line to `~/.flywheel/config.yaml` when I have one already. Each is easy to forget. Until all are done nothing happens in the repo, and `flywheel status` calls it broken.

## Solution

`flywheel init` finds out what it can, asks me only about the rest with a suggestion I can accept by pressing Enter, and shows me everything it is about to do. After one yes it makes the label, opens a PR with the setup, and adds the repo to this machine's config. My checkout stays as it is. Merging the PR is the last step: Flywheel then starts to work there. Until then it starts nothing in that repo, and `flywheel status` says which PR it is waiting for.

## User Stories

1. As a dev, I want to run `flywheel init` in a clone or any of its subfolders, or give it the path of one, so that I do not have to type what the clone already says.
2. As a dev, I want it to stop with a clear reason before it asks me anything when the repo cannot be served, so that I do not answer questions for nothing.
3. As someone new to Flywheel, I want my machine's config to be made together with the setup of my first repo, so that one command is enough.
4. As a dev, I want it to suggest the checks from my `package.json` and let me change them, so that builders are held to the commands I already use.
5. As a dev, I want to confirm a second time when I give no checks, so that I do not let builders finish with broken code by accident.
6. As a dev, I want it to suggest the builder and the reviewer from the executors of this machine, so that I can accept a sensible choice with one key.
7. As a dev, I want to be warned when the repo is public and to have to say yes on purpose, so that I never let strangers write to my agents by accident.
8. As a dev, I want to be asked about CI when the repo has no workflow, so that PRs do not wait for checks that never come.
9. As a dev, I want to see all the changes before they are made and confirm them once, so that nothing surprises me.
10. As a dev, I want to leave at any question with nothing changed, so that I can try the command without risk.
11. As a dev, I want the setup to arrive as a PR that explains itself, so that I and my colleagues can review it like any other change.
12. As a dev, I want my files, my staged changes and my branches left as they are, so that I can run the command in the middle of other work.
13. As a dev, I want the repo added to my `config.yaml` with my comments and layout left as they are, so that the file stays mine.
14. As a dev whose `config.yaml` has an unusual shape, I want the file left alone and the lines to add printed, so that it is never damaged.
15. As a dev, I want to be told what was done and what was not when a step fails, so that I know where I stand.
16. As a dev, I want to run the command again and have it do only what is missing, so that I never have to clean up by hand or get a second PR.
17. As a dev, I want a repo that a colleague has already set up to be added on my machine without a new PR, so that several machines can serve it.
18. As a dev who has a setup file from an earlier `flywheel init` that was never pushed, I want that file to be used, so that I do not answer again what I have written down.
19. As a dev, I want Flywheel to start in the repo once I merge the setup PR, and not before, so that merging is both my approval and the last step.
20. As a dev, I want `flywheel status` and `flywheel doctor` to say that a repo is waiting for its setup PR, so that I do not take it for broken.
21. As an agent or a script, I want to give every answer as a flag, so that I can run the command without a terminal.
22. As an agent or a script, I want to be told which flag is missing when a choice may not be made for me, so that I can ask my dev and run it again.

## Implementation Decisions

### The parts

- **The existing `init` module is reworked**, not joined by a second command. What it does well stays: the guess of the checks with the install step first, the name that GitHub gives the repo, the machine config for a new machine, and the advice when a repo asks for executors this machine does not have.
- **The rules** are pure: suggesting checks and roles, writing the setup file, and editing the text of the machine config. They read no disk and call no program.
- **The look** gathers what is in place, in the clone, on GitHub and in the machine config, and changes nothing. `status` and `doctor` use its question about the setup PR.
- **The questions** go through a small interface with one implementation for the terminal, so that tests can answer them.
- **The config module** stays the only one that reads and checks both config files. It tells a repo without a setup file apart from one whose file is wrong, which today are both just problems.
- The kernel, the journal and the watch are not touched: setting up a repo is not part of a story.

### The command

`flywheel init [<path>]`, with these flags:

| Flag | Meaning |
| --- | --- |
| `--check "<command>"` | A check. May be given several times. Exists today. |
| `--no-checks` | The repo has no checks. |
| `--builder <names>`, `--reviewer <names>` | Executor names, separated by commas, the preferred first. |
| `--ci`, `--no-ci` | Whether PRs wait for CI. |
| `--public` | Work in this repo although it is public. |
| `--yes` | Do not ask for the confirmation at the end. |

- A question whose answer is given as a flag is not asked.
- Without a terminal nothing is asked. The suggestions are used, with three exceptions, each of which ends the command with a message that names the flag: no checks could be suggested, the repo is public, and `--yes` is missing. In the last case the preview is still printed.
- Flags that contradict each other, unknown flags and unknown executor names are errors, before anything is changed. When the repo has a setup already, the flags about it have no effect, and the command says so.
- The exit code is 0 when the repo is fully set up on this machine or only the merge of the setup PR is missing. Otherwise it is 1.
- Leaving at any question, with Ctrl-C or the end of the input, changes nothing.
- The questions are plain lines of text. There is no new dependency.

### Before the first question

The command stops here, with a reason and what to do about it, when:

- the machine config is there but wrong, or names no executor. A machine without one is fine: it gets the two executors that `init` writes today;
- the path is not in a git repo, or the repo has no `origin`;
- `origin` is not on GitHub. The address is taken as it is written in the clone, before git's own `insteadOf` rules. A host with a dot in its name has to be `github.com`. One without a dot is taken for an SSH alias, as today, and GitHub must know the repo and let the account push to it. The message says that a home has to be on GitHub;
- `gh` is missing or not signed in, or GitHub cannot be reached;
- the repo is archived, or the account may not push to it;
- the repo is in the machine config with another path. The message shows both paths.

From a subfolder the root of the clone is used, and from a linked worktree the main one. Names of repos are compared without regard to capitals, and paths after links are resolved. The programs named under `bins` in the machine config are the ones that are used.

Then the command fetches `origin`. What it reads about the repo comes from the fetched default branch and from GitHub, with one exception: a setup file in the checkout, below.

### What it finds

| What is there | What the command does |
| --- | --- |
| The default branch has `.agents/flywheel.yaml` | No questions about the setup and no PR. It adds the label and the entry in the machine config if they are missing. |
| A setup PR is open | Prints its link, asks no questions about the setup, and does the rest that is missing. |
| Neither, but the checkout has `.agents/flywheel.yaml` | Asks no questions about the setup. The PR carries that file as it is, and the preview says where it comes from. |
| None of these, also when an earlier setup PR was closed without a merge | Asks, and opens a PR. |
| Everything is in place | Says so and changes nothing. |

- The setup PR is the open PR from the branch `flywheel-setup` of the same repo to its default branch. A PR from a fork never counts, whatever its branch is called.
- When the file on the default branch or in the checkout is wrong, or lacks `public: true` in a public repo, the command stops and says so. It never changes a setup that exists, and `--public` does not override it.
- When the setup on the default branch names no executor this machine has, the label and the entry are still made, and the command ends with today's advice on which executors to define, and exit code 1.

### The questions

They come in this order.

1. **Public**, only for a public repo: that strangers can write to the agents there, for example in comments on an issue, and whether Flywheel may work there anyway. The default is no, and no ends the command with nothing changed.
2. **Checks.** The suggestion comes from the root `package.json`, as today: the install command that fits the lockfile, because a story has a fresh clone, and then the scripts. New is that a script called `check` is taken alone, in place of `typecheck`, `lint` and `test`.
   - Enter accepts the suggestion. Otherwise the dev types one command per line, and an empty line ends the list. `none` means no checks.
   - No checks, in whatever way, need a second yes, because builders could then finish with broken code. The flag `--no-checks` is that yes.
   - The commands are never run.
3. **Builder and reviewer.** The builder's suggestion is every executor in the order of the machine config, the reviewer's is the same list reversed. The dev can type other names, separated by commas; an unknown one is said and asked again. With only one executor there is nothing to ask, and the command says that the same model will build and review.
4. **CI**, only when the default branch has no file in `.github/workflows/`: whether PRs should wait for CI all the same. The default is no. With a workflow, PRs wait for CI.

### The setup file

It is shorter than what `init` writes today, so that later changes to the defaults reach the repo. It holds a comment of one line, `roles` and `checks`, and otherwise only what differs from the defaults: `base` when the default branch is not `main`, `ci: false`, and `public: true`. For example:

```yaml
# How Flywheel works in this repo. It is read from the default branch.
roles:
  builder: [opus, sonnet]
  reviewer: [sonnet, opus]
checks: ["bun install --frozen-lockfile", "bun run check"]
public: true
```

The text must pass `parseRepo` and give back the same answers before it is used.

### The preview and the changes

The preview shows, for each thing that is missing, what will be done: the label, the whole setup file with the branch and the PR, and the machine config, whole when it is new and as a diff otherwise. What is in place already is named as such. One question follows, with yes as the default.

Then the changes are made in this order. Each looks first and is safe to repeat.

1. **The label**, `flywheel` or the one that the setup names.
2. **The branch `flywheel-setup` and its PR.** One commit on top of the fetched default branch, by the dev's own git identity, that adds only the setup file. The files, the index, the current branch and all local branches of the clone stay as they are. When the branch is on `origin` without an open PR, it is replaced only if it changes nothing but the setup file; otherwise the command stops and names the branch. A replacement must not overwrite a push that came after the look.
3. **The machine config.** When the clone's `origin/HEAD` does not point to the default branch, it is set as well, because Flywheel reads the setup through it.

When one fails, the command stops there, says what was done and what was not, and that it can be run again. Nothing is undone. This is a change: today a label that is refused is left to the dev and the rest goes on.

The PR is called "Set up Flywheel". Its text says that Flywheel starts to work in the repo once the PR is merged, what the choices in the file are, how a first story starts (a spec on `spec/<issue>-<slug>`, then the label on the issue), and that more settings exist, `members` for a hub among them. It links to the guides.

At the end the command prints the PR's link and that merging it is the last step, and says so when no watch is running.

### The edit of `config.yaml`

- A file that is not there is written as today, with the repo in it.
- Otherwise it is a small edit of the text. It handles a file without `repos`, `repos: []`, `repos:` with nothing after it, and a list with one `- ` entry per repo at any indentation.
- Before anything is written, the result is parsed. It must equal the old config plus exactly this one repo at the end of `repos`.
- When the shape is another one or that comparison fails, the file is left alone. The preview says so, the other changes are still made, and the command ends by printing the lines to add by hand, with exit code 1.
- The new file replaces the old one in one step, because a running watch may read it at any moment. The file's permissions stay, and when `config.yaml` is a link, the file it points to is replaced and not the link.
- When the file has changed since the preview, nothing is written and the command says to run it again.

### Waiting for the setup PR

- When a repo of the machine config has no setup file on its default branch, `flywheel status` and `flywheel doctor` look for its setup PR. With one open, `status` says that the repo waits for its setup PR, with the link, and not that its config is broken. `doctor` shows it as a `note`, so it does not make `doctor` fail.
- Without one, both say what they say today, and that `flywheel init` sets it up. When GitHub cannot be asked, they say what they say today.
- Nothing about this is stored. The watch does not change: it starts nothing without a setup file, and picks the file up on the pass after the merge.

### Documents

The README, the guides to configuration and trouble, the architecture document and the usage text describe the command as it is now. The changelog has the change under a heading for the next version, and says that a run without a terminal now needs `--yes`.

## Testing Decisions

A good test does what a dev or a script does and checks what is left behind on disk, in git and on GitHub. It does not check which functions were called. No test needs the network or a real account.

There are two seams:

- **Seam 1: the real command as a process.** `flywheel init` runs with a temporary `FLYWHEEL_HOME`, real git repos in a temporary folder, and a stand-in for `gh` that keeps the state of labels, PRs and the repo between calls. It is found on the `PATH`, and under `bins.gh` where there is a machine config. The origin's address is written as one on GitHub, and an `insteadOf` rule leads git to the local folder.
  - The whole way with flags, on a new machine and on one with a config: the label, the branch with one commit and one file, the PR, the entry in the config, and an exit code of 0.
  - Each reason to stop before the first question, with nothing changed.
  - Each row of the table under "What it finds", and a PR from a fork with the same branch name.
  - A failure at each of the three changes, followed by a second run that does only the rest.
  - A checkout with uncommitted and staged changes on another branch is exactly the same afterwards.
  - Without a terminal: each of the three exceptions names its flag and changes nothing.
  - `status` and `doctor` before the merge, after it, and with GitHub out of reach.
- **Seam 2: the rules and the questions, called directly.**
  - The suggested checks for each lockfile and each mix of scripts, and the suggested roles for one, two and three executors.
  - The setup file for each combination of answers, read back with `parseRepo`.
  - The edit of `config.yaml` for each shape it handles, with comments kept, and for shapes it must refuse.
  - The questions, with the answers given by a script in place of the terminal: Enter for each suggestion, other answers, a wrong executor name, no checks with and without the second yes, no to a public repo, no to the preview, and the end of the input at each question.

Prior art:

- The tests of `init` show the cases that matter today. Those whose behaviour changes here are rewritten, and the others stay.
- The test of `flywheel status` starts the real command with a `gh` that is a small script, and is the model for seam 1.
- The fixtures for git make real origins and clones in a temporary folder. Their origins are plain folders, so the address that looks like GitHub is new here.
- The fake GitHub of the forge tests shows which answers GitHub gives. It lives inside the test process, so the stand-in for seam 1 needs a file for its state.

No sandbox can be started from within an agent's sandbox on macOS, and no `ps`. So the new tests start no agents and no watch, and are not put into the test files that do.

## Out of Scope

- Asking which models to use on a new machine, setting up notifications, and installing the launchd service.
- A second command for adding a repo.
- Members of a hub and homes on GitLab. Members are added to the setup file by hand.
- Cloning a repo, or naming one as `owner/name`.
- GitHub Enterprise.
- Changing or removing a setup that exists.
- Suggesting checks for repos without a `package.json`, and running checks.
- Menus that are used with the arrow keys.
- Making a release.

## Further Notes

- Before merging, the maintainer runs the command from the branch once on a small real repo, and looks at the PR that it opens. The builder does not do this and does not need to ask for it.

## Open unknowns

None.
