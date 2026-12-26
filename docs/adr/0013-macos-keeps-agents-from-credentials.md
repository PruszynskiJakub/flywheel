# 13. macOS keeps agents from the dev's credentials

Status: proposed · 2026-12-26

## What we saw

In the leaflet-v4 experiment the first builder looked at `~/.npmrc` through a filter that missed one line, and printed
a registry login into its log. The guard judges what a call writes, not what it reads. The watch also handed its whole
environment to every agent, with each key that the dev's shell exports.

## Decision

- An agent runs under `sandbox-exec`, with one rule: the files that usually hold logins (`src/run/credentials.ts`) can
  be neither read nor moved. It holds for all that the agent starts, however it tries. Everything else is allowed.
- Shell profiles are hidden when they hold a key. Variables with a name such as `*_TOKEN` or `*_API_KEY` are taken out.
- npm, pnpm and yarn get a copy of `~/.npmrc` with the registries and no login.
- The guard refuses the commands that print a login from the keychain, and `gh`'s own file: agents read the issue with
  `gh`, so macOS cannot hide it from them.
- `mayRead` in the machine config lets agents read some of it after all, for example `["~/.npmrc", $OPENAI_API_KEY]`.
  `["~"]` hides no file, and then there is no sandbox.

## Cost

- A project with a private registry, private git dependencies over SSH, or tests that need a key works only with `mayRead`.
- A sandbox cannot start another. Chromium with its own sandbox on crashes (Playwright has it off unless told), and
  tools that sandbox their builds, such as Swift's, may fail. `sudo` does not work either.
- Only macOS. Elsewhere files stay readable, and `flywheel doctor` says so.
- It keeps honest agents from mistakes. It does not stop one that wants to get out: `gh` is still signed in, the
  network is open, and a login in a file we do not know of is not hidden.

## Turned down

**Rules in the guard for reading.** It sees the words of a command. A script, a link or a wildcard gets past it.

**Claude Code's own sandbox.** It covers the commands and not the other tools, and also shuts off the network and writing,
which agents need for dev servers, browsers and Docker.
