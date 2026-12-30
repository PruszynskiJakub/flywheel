# Flywheel

Flywheel turns a GitHub issue into a pull request that is ready for you to merge. You write a spec and put a label
on the issue. On your machine, one Claude Code agent builds it and proves that it works, and a second one reviews it.
Flywheel pushes, opens the PR, waits for CI, and repairs conflicts and red checks. You always do the merge.

It is an early version. Read [what it can do on your machine](docs/safety.md) first, and try it on a repo that does
not matter.

## What you need

- macOS, or Linux with `bubblewrap`. Windows is not supported.
- [Bun](https://bun.sh) 1.3.13 or newer, and git
- [Claude Code](https://code.claude.com), signed in. Agents use your subscription.
- [GitHub CLI](https://cli.github.com), signed in with `gh auth login`
- A GitHub repo that you may push to, and that git can fetch and push without asking for a password

## Install

```sh
bun add -g flywheel@https://github.com/PruszynskiJakub/flywheel/releases/download/v0.4.0/flywheel-0.4.0.tgz
flywheel --version
```

If the shell does not find `flywheel`, add `~/.bun/bin` to your `PATH`.

## Your first pull request

**1. Set up.** In your clone of the repo:

```sh
flywheel init
```

It asks what it cannot find out, with a suggestion that Enter accepts, and shows everything it is about to do. After one
yes it makes the label `flywheel` on GitHub, opens a PR with the repo's setup, and adds the repo to
`~/.flywheel/config.yaml` on your machine. Your files and branches stay as they are. Before the yes you can leave at any
question, and nothing has changed.

**Merge that PR.** It holds one file, `.agents/flywheel.yaml`. Until it is merged, Flywheel starts nothing in the repo.

You can run `init` again at any time: it does only what is missing. If a colleague has set the repo up already, it only
prepares your machine. A script or an agent gives the answers as flags, and `--yes` for the last one:

```sh
flywheel init --check "npm ci" --check "npm test" --yes
```

`flywheel --help` lists the flags.

**2. Check.** Once the PR is merged, nothing may say `WRONG`:

```sh
git fetch
flywheel doctor
```

**3. Write a spec.** Open an issue, say #12. Copy the template from [the guide to specs](docs/spec.md), fill it in, and
push it on a branch of its own:

```sh
git switch -c spec/12-greeting
mkdir -p .agents/specs/12-greeting
# write .agents/specs/12-greeting/spec.md
git add .agents/specs && git commit -m "spec: greeting" && git push -u origin spec/12-greeting
```

**4. Start.** Put the label `flywheel` on the issue, and leave this running:

```sh
flywheel watch
```

`flywheel status` in another terminal says what happens. If the spec is not ready, a comment on the issue says why.

**5. Merge.** The PR stays a draft until the review and CI have passed. To have something changed, request changes on the
PR, or write a comment that starts with `Flywheel:`. If an agent has a question, it is on the issue: answer there.

## Commands

| Command | What it does |
|---|---|
| `flywheel init` | Sets up the repo you are in with a PR, and this machine |
| `flywheel doctor` | Checks both, and changes nothing |
| `flywheel watch` | Takes labelled issues and moves every story on |
| `flywheel status` | What every story is doing. `--stats`: how it has gone so far |
| `flywheel logs 12` | What the agents did on an issue |
| `flywheel stop 12` | Ends the agent of an issue now |
| `flywheel run 12` | Starts without the label, or goes on after a stop |
| `flywheel friction` | What agents say cost them time |
| `flywheel unlock 12` | Frees an issue held by a machine that is gone |
| `flywheel service` | Prints a file that keeps the watch running on macOS |

## Update

Stop the watch, install the newer version from [the releases](https://github.com/PruszynskiJakub/flywheel/releases)
with the same `bun add -g flywheel@…` command, and start the watch again. What changed is in the [changelog](CHANGELOG.md).

## Uninstall

Stop the watch, then `bun remove -g flywheel`. Work that was not pushed is in `~/.flywheel`: look there before you
delete it.

## More

- [Writing a spec](docs/spec.md)
- [Configuration](docs/configuration.md)
- [Safety and limits](docs/safety.md)
- [When something goes wrong](docs/troubleshooting.md)
- [How it is built](docs/architecture.md), and [why](docs/adr/README.md)

Feedback is welcome as [an issue](https://github.com/PruszynskiJakub/flywheel/issues/new/choose). This repo is public,
so leave out client names and private code.

## Licence

[MIT](LICENSE). It contains rules from another project: see [the notices](THIRD_PARTY_NOTICES.md).
