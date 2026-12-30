# 04: It does only what is missing, and says where it got to

**What to build:** `flywheel init` can be run again at any time, in a repo that a colleague has set up, and with a setup file from an earlier version still in the checkout. It finds what is there and does the rest. When a step fails it stops, says what was done and what was not, and the next run goes on from there. There is never a second PR.

**User stories:** 15, 16, 17, 18.

**Blocked by:** 01, 02.

**Status:** ready-for-agent

- [ ] Each row of the table under "What it finds" behaves as written, run as the real command: setup on the default branch; a setup PR that is open; a setup file only in the checkout; none of these, also after a setup PR that was closed without a merge; everything in place. In the last case it says so, changes nothing, needs no `--yes`, and exits 0.
- [ ] A setup on the default branch gives no PR, only the label that it names and the entry in the machine config, as far as they are missing. With an open setup PR its link is printed and the label is the one that its file names.
- [ ] The preview names what is in place already, and for a file from the checkout it says where it comes from. The PR carries that file as it is, comments included.
- [ ] A PR from a fork with the branch `flywheel-setup` does not count.
- [ ] When the repo has a setup, flags about it have no effect and the command says so.
- [ ] A setup file on the default branch or in the checkout that is wrong, or that lacks `public: true` in a public repo, stops the command with the reason. `--public` does not change that.
- [ ] A setup on the default branch that names no executor of this machine: the label and the entry are made, today's advice on the executors to define is printed, exit code 1.
- [ ] A branch `flywheel-setup` on `origin` without an open PR is replaced when it changes nothing but the setup file. Otherwise the command stops and names it, and the branch stays. A push to it that comes after the look is not overwritten.
- [ ] A failure at the label, at the branch or PR, and at the machine config each: the command says what was done, what was not, and that it can be run again; nothing is undone; exit code 1. A second run then does only the rest, and there is one PR at the end.
- [ ] An `origin/HEAD` that does not point to the default branch counts as missing and is set, also when nothing else is.

**Notes**

- This is where today's behaviour changes: a label that is refused ends the command. The existing tests about that are rewritten; the ones whose behaviour stays are kept.
- A push between the look and the change can be made by the stand-in for `gh`, when it is asked for the label.
- Between the push of the branch and the PR the command can fail too. The second run then finds the branch without a PR.
