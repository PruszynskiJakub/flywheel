# 03: It finds the clone, and stops early when the repo cannot be served

**What to build:** `flywheel init` works from the root of a clone, from any subfolder, from a linked worktree, and with the path of a clone as its argument. When the repo cannot be served, it says why and what to do about it before it asks or changes anything.

**User stories:** 1, 2.

**Blocked by:** 01.

**Status:** ready-for-agent

- [ ] From a subfolder, from a linked worktree and with `<path>`, the entry in the machine config names the root of the main clone, with links resolved.
- [ ] Each reason under "Before the first question" of the spec stops the command with its own message, what to do about it, exit code 1 and nothing changed on disk, in git or on GitHub: a machine config that is wrong; one without executors; no git repo; no `origin`; an `origin` that is not on GitHub; `gh` missing; `gh` not signed in; GitHub out of reach; the repo archived; no right to push; the repo in the machine config with another path, with both paths shown.
- [ ] `origin` is judged as it is written in the clone, before `insteadOf`. A host with a dot is accepted only when it is `github.com`, in each way to write an address (`git@`, `ssh://`, `https://`), and the message for another one says that a home has to be on GitHub. A host without a dot is taken for an SSH alias, and accepted when GitHub knows the repo and lets the account push.
- [ ] The name of the repo in the machine config is compared without regard to capitals, and its path after links are resolved: the same clone reached through a link is not another path.
- [ ] The `gh` and `git` under `bins` in the machine config are the ones that are used.
- [ ] An error from `git fetch` stops the command in the same way.

**Notes**

- Today any address that ends in `owner/name` counts, also one on another host.
- An empty repo has no default branch to fetch. By story 2 that is a reason to stop as well, said in plain words.
