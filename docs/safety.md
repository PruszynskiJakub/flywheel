# Safety and limits

Flywheel starts agents that work without asking you first. Know this before you label an issue.

## What it does in your name

- **It acts as you on GitHub.** It pushes branches, opens PRs, and writes comments through your `gh` login. After a merge it
  closes the issue and deletes the story's branches. It never merges.
- **It uses your subscriptions**, Claude's and that of any model you use through pi. A small story takes at least two agent
  runs, a larger one many more. There is no limit on cost, only on time and attempts. `cap` limits how many work at once.
- **It leaves traces in the repo.** Specs, handoffs, reviews and proof, screenshots too, are committed under
  `.agents/specs/`.

## What holds agents back

- Every command they run is in a sandbox. It can write the story's own clones and temporary folders, and does not see the
  rest of your home folder or your logins.
- They get no GitHub token. Flywheel itself pushes, and looks through each push and comment for common kinds of secrets.
- They cannot change Flywheel's config, `AGENTS.md`, `CLAUDE.md` or the spec.

## What does not

- **The network is open.** An agent can send away whatever it can read, which includes the code.
- **The sandbox is young.** On macOS it has been tried on little real work.
- **Code that you run or merge has your rights.** Read the PR.
- **Text on an issue is read by agents.** This is why public repos are off until you allow them.
- The secret scan cannot see into pictures, and does not know every kind of secret.
- `sandbox: none` lets agents' commands do all that you can.

For more distance, run Flywheel in a virtual machine or under a separate user. The details are in
[record 16](adr/0016-commands-run-in-a-sandbox.md).

## Your data

Flywheel has no server and sends no usage data. Logs and stories stay in `~/.flywheel`. Agents work through Claude Code, so
Anthropic gets what they read, as when you use it yourself. With `harness: pi` the model's provider gets it, such as OpenAI. Check that a client allows this before you use it on their code.

## Not supported yet

- Windows, issues outside GitHub, and other agents than Claude Code and pi
- Flutter projects in the sandbox, and Docker unless you open it up
- Tools that set up git hooks during install, such as husky and lefthook: they are refused
- Private package registries work only with `mayRead: ["~/.npmrc"]`
