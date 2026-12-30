# When something goes wrong

Start with these. The first says what is broken, the second what each story waits for, the third what its agents did.

```sh
flywheel doctor
flywheel status
flywheel logs 12
```

The watch writes its own log to `~/.flywheel/watch.log`.

| What you see | What to do |
|---|---|
| `command not found: flywheel` | Add `~/.bun/bin` to your `PATH` |
| `WRONG GitHub login` | `gh auth login` |
| `waits for its setup PR` | Merge the PR that `flywheel init` opened. Nothing is broken, and nothing starts in the repo until then |
| `has no .agents/flywheel.yaml on its default branch` | No setup PR is open. If you have just merged it, `git fetch`. Otherwise run `flywheel init` in your clone |
| `flywheel init` stopped halfway | It says what was done and what was not. Run it again: it does only the rest, and never opens a second PR |
| `flywheel init` prints a line to add by hand | It could not edit your `config.yaml` safely. Add the line under `repos:` |
| `has a branch flywheel-setup that changes more than` the setup | Somebody uses that name for other work. Rename or delete the branch on GitHub, then run `flywheel init` again |
| `it is public, and strangers can write to your agents there` | Set `public: true` in the repo's config, if that is fine |
| `bubblewrap is not installed` | `sudo apt install bubblewrap`. Newer Ubuntu versions also block it: see below |
| Nothing happens after the label | Is `flywheel watch` running? Look for a comment on the issue, then at `flywheel status` |
| "Flywheel cannot start on this spec" | The comment lists what is missing. Push a fix to the spec branch |
| It asks a question | Answer on the issue |
| A story has stopped | `flywheel status` says why. Fix it, then `flywheel run 12` |
| "no CI showed up" | Set `ci: false` in the repo's config if it has no CI, then `flywheel run 12` |
| Checks pass for you and fail for agents | They run in a fresh clone, in a sandbox, without your logins. Look at `mayRead` and `mayWrite` in [the configuration](configuration.md) |
| "NO ROOM", or agents are held back | The cap is reached or the machine is busy. It goes on by itself |
| An issue is held by another machine | If that machine is gone: `flywheel unlock 12`. Work it did not push is only there |

**To stop everything:** end the watch with Ctrl-C. Agents that are at work go on until they are done; `flywheel stop 12`, given
while the watch still runs, ends one. To drop a story for good, close its issue.

**Ubuntu 24.04 and newer** let no program make the kind of sandbox that Flywheel needs. This allows it until the next
restart, for all programs:

```sh
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
```

**To keep the watch running on macOS**, also after a restart:

```sh
flywheel service > ~/Library/LaunchAgents/local.flywheel.watch.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.flywheel.watch.plist   # start
launchctl bootout gui/$(id -u)/local.flywheel.watch                                  # stop
```

## Reporting a problem

[Open an issue](https://github.com/PruszynskiJakub/flywheel/issues/new/choose) with the version and the lines that matter.
It is public: take out client names, private code and logins first.
