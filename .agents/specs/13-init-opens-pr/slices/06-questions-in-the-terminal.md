# 06: In a terminal it asks, with suggestions to accept

**What to build:** A dev runs `flywheel init` in a terminal without flags. It asks only what it could not find out, in the spec's order, each with a suggestion that Enter accepts. It shows the preview and asks once. Leaving at any point changes nothing.

**User stories:** 4, 5, 6, 7, 8, 9, 10.

**Blocked by:** 02, 03, 04.

**Status:** ready-for-agent

- [ ] The order is: public (only a public repo; it says that strangers can write to the agents, for example in comments; default no), checks, builder, reviewer, CI (only without a file in `.github/workflows/` on the default branch; default no), and after the preview one question with yes as its default.
- [ ] Checks: Enter takes the suggestion. Otherwise one command per line, an empty line ends the list, and `none` means no checks. No checks, in whatever way, need a second yes.
- [ ] Roles: Enter takes the suggestion, other names are separated by commas, and an unknown name is said and asked again. With one executor nothing is asked, and the command says that the same model will build and review.
- [ ] A question whose answer came as a flag is not asked, and `--yes` leaves out the last one. With a setup in place, in a PR or in the checkout, nothing about the setup is asked.
- [ ] Every reason to stop from slice 03, and wrong flags from slice 02, come before the first question.
- [ ] No to a public repo, no to the preview, Ctrl-C and the end of the input at each question leave disk, git and GitHub as they were, with exit code 1.
- [ ] The questions are plain lines of text and there is no new dependency.
- [ ] Seam 2 covers each case that the Testing Decisions list for the questions, with a script in place of the terminal.

**Notes**

- In an agent's sandbox on macOS no pseudo-terminal can be opened (`expect`, `script` and Python's `pty` all fail with "out of pty devices"). The real command can still be driven: `bun --preload <file> src/cli.ts init`, with a preload that only sets `process.stdin.isTTY` to true, reads its answers from a pipe. The preload is a tool for proof and is not committed as part of the product. Ctrl-C can be tried as a signal to that process.
- What this leaves for a person is how it looks and feels in a real terminal. Say so in `pr.md`.
