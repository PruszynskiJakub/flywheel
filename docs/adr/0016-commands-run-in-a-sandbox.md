# 16. Every command of an agent runs in a sandbox

Status: proposed · 2026-12-26 · replaces most of [record 13](0013-macos-keeps-agents-from-credentials.md)

## What we saw

An audit found that nothing but words held an agent back. The guard reads the text of a command, and a script, a link or
a variable gets past that. An agent could write any file of the dev's, use the dev's `gh`, and forge `end.json`, on which
the watch pushes. Story folders were worktrees, so they shared hooks and config with the dev's clone: what an agent
wrote there ran later with the dev's rights.

## Decision

- **Each command line runs in a sandbox, and all is refused that is not allowed.** `sandbox-exec` on macOS, `bwrap` on
  Linux. It can write the story's clones, a scratch folder and a home folder of the story's own. It can read those, the
  run's material, the system and the toolchains. The rest of the dev's home folder is not there, nor are logins.
- Claude Code itself stays outside, as it needs its login and its own files. `CLAUDE_CODE_SHELL_PREFIX` gives every
  command line to `flywheel box`: Bash, Monitor and MCP servers of the repo. When that cannot start a sandbox, nothing runs.
- **Claude Code's own file tools are held by the guard**, to the same files, and never to `.git`.
- **Each story has its own clones.** Commands cannot write their git config and hooks, nor `.claude`. The watch takes
  commits over with `git fetch`, which is made for repos one does not trust, and runs git in the clone inside the sandbox.
  It pushes from the repo's own clone, with hooks off.
- **Agents hand in through tools, not commands.** `finish`, `evidence`, `review`, `ask` and `friction` are an MCP server
  outside the sandbox. It writes where commands cannot. Checks and proof files go through the sandbox. The watch looks
  again before it believes a result: the commits exist, and no protected file changed.
- **No `gh`.** The issue and its comments come as a file, which says which comments are not the dev's.
- Settings and MCP servers of a repo count as its base has them, not as an agent changed them.
- No agent starts where there is no sandbox. `sandbox: none` in the machine config turns it off, and what record 13
  decided then holds. `mayRead` and `mayWrite` open more.

## Cost

- **macOS is tried on one small story only.** A real builder and reviewer took it to a merge under `sandbox-exec`, on a local
  repo with a simulated forge. The checks of a Next.js app pass there too, with Playwright's headless Chromium. Other
  browsers, simulators and full Xcode builds are not tried, and are the likeliest to need more.
- Where Xcode is the chosen developer folder, its app can be read, as `git` and the compilers are in it. `/usr/bin/git` by
  its full path takes seconds there: it may not write its cache, by which the dev's own `git` is found.
- On macOS commands may use the service that watches files (FSEvents), as dev servers do not start without it. It tells
  them the names of files that change anywhere, also the dev's, but not what is in them.
- On macOS commands may write pnpm's lock files in `/tmp`, which pnpm 12 does not start without. The dev's own pnpm uses the
  same ones, so an agent can make it wait. Only plain files can be made there, and none can be removed or renamed: a folder
  in the place of a lock would make the dev's pnpm fail.
- Flutter does not run: its SDK writes to its own folder. `mayWrite` for that folder would let an agent change a program
  that the dev runs.
- The network is open. An agent can still send away what it can read, and reach servers on this machine.
- It is no wall against a hole in the kernel, in Claude Code or in the guard. For that, run Flywheel in a VM.
- The guard looks at a path before Claude Code opens it. A program of the agent's that swaps a link in between could get a
  file tool out. Commands cannot do that.
- Bad code is still possible: what an agent writes runs with the dev's rights once the dev runs or merges it.
- Commits that the watch has not taken over yet are lost when someone deletes the story's folder by hand.
- A clone takes more disk and time than a worktree.
- The dev's `pre-push` hooks do not run, so Git LFS does not upload new files.
- `git worktree add` is refused, as it writes to `.git`. A skill that wants a worktree gets a clone in the scratch folder.
- Tools that set git hooks up during install (husky, lefthook) are refused.
- Docker's socket is not there unless `mayWrite` names it. Naming it gives the whole machine away.
- Caches of package managers belong to a story, so the first install is slower.
- On Linux a program started with `&` ends with its command. Agents are told to use background commands.
- Hooks in a repo's own `.claude/settings.json`, as the base has them, may run outside the sandbox.
- Linux needs `bubblewrap`.

## Turned down

**Claude Code's own sandbox.** It can be left by a setting, and shuts off things that agents need, such as dev servers.

**Rewriting commands in a hook.** When the hook fails, the command runs as it was.

**A VM or container as part of Flywheel.** It keeps more out, but the dev's toolchains, simulators and logins would have
to be set up again inside. It can be put around Flywheel as it is.
