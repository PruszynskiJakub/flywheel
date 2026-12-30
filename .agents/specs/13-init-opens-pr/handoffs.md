# Handoff

## Goal

`flywheel init` finishes the setup

## Outcome

`sliced`

## Progress

Size: large. The spec has several parts that can each be built and checked alone (the setup PR, flags, early stops, re-runs, the config.yaml edit, terminal questions, status/doctor, documents), so it is sliced and nothing is built.

Eight slices are in home/.agents/specs/13-init-opens-pr/slices/, and together they cover all 22 user stories:
- 01: new machine, `--yes`: preview, label, PR, machine config. It also brings the `gh` stand-in for seam 1. Stories 3, 11, 12, parts of 9 and 22. No blockers.
- 02: every answer as a flag, plus the suggestions. Stories 21, 22, and 4-8 without questions. After 01.
- 03: finds the clone and stops early. Stories 1, 2. After 01.
- 04: does only what is missing, failures and second runs. Stories 15-18. After 01, 02.
- 05: edit of an existing config.yaml. Stories 13, 14. After 01.
- 06: questions in the terminal. Stories 4-10. After 02, 03, 04.
- 07: status and doctor name the setup PR. Story 20. After 01.
- 08: guides, and the whole way including the merge. Story 19, and 3 end to end. After all others.

Slice 01 says how the command stays safe until the later slices exist: it refuses public repos and existing setups, and prints the config lines instead of editing.

Tried in this sandbox, and written into the slices:
- An `insteadOf` origin works with `git fetch`, while `remote.origin.url` keeps the GitHub address.
- `flywheel watch --once` runs when the machine config says `sandbox: none`.
- No pseudo-terminal can be opened here. A bun preload that sets `isTTY` on a piped stdin worked in a small script, not yet with `init`; slice 06 proposes it for proof. The look in a real terminal is left to a person.

Readings I chose, for the reviewer to check:
- An empty repo (no default branch to fetch) is one more reason to stop early, from story 2. The spec's list does not name it.
- With an open setup PR, the label is the one named by the file in that PR.
- The setup PR is not a draft, because merging it is the last step.

## Next action

Review the slices. Then a builder starts with slices/01-setup-arrives-as-a-pr.md, the only one without blockers.

## Traceability

| Story | Verdict | Proof | Files |
|---|---|---|---|
| 1. As a dev, I want to run `flywheel init` in a clone or any of its subfolders, or… | none | - | - |
| 2. As a dev, I want it to stop with a clear reason before it asks me anything when… | none | - | - |
| 3. As someone new to Flywheel, I want my machine's config to be made together with… | none | - | - |
| 4. As a dev, I want it to suggest the checks from my `package.json` and let me cha… | none | - | - |
| 5. As a dev, I want to confirm a second time when I give no checks, so that I do n… | none | - | - |
| 6. As a dev, I want it to suggest the builder and the reviewer from the executors … | none | - | - |
| 7. As a dev, I want to be warned when the repo is public and to have to say yes on… | none | - | - |
| 8. As a dev, I want to be asked about CI when the repo has no workflow, so that PR… | none | - | - |
| 9. As a dev, I want to see all the changes before they are made and confirm them o… | none | - | - |
| 10. As a dev, I want to leave at any question with nothing changed, so that I can t… | none | - | - |
| 11. As a dev, I want the setup to arrive as a PR that explains itself, so that I an… | none | - | - |
| 12. As a dev, I want my files, my staged changes and my branches left as they are, … | none | - | - |
| 13. As a dev, I want the repo added to my `config.yaml` with my comments and layout… | none | - | - |
| 14. As a dev whose `config.yaml` has an unusual shape, I want the file left alone a… | none | - | - |
| 15. As a dev, I want to be told what was done and what was not when a step fails, s… | none | - | - |
| 16. As a dev, I want to run the command again and have it do only what is missing, … | none | - | - |
| 17. As a dev, I want a repo that a colleague has already set up to be added on my m… | none | - | - |
| 18. As a dev who has a setup file from an earlier `flywheel init` that was never pu… | none | - | - |
| 19. As a dev, I want Flywheel to start in the repo once I merge the setup PR, and n… | none | - | - |
| 20. As a dev, I want `flywheel status` and `flywheel doctor` to say that a repo is … | none | - | - |
| 21. As an agent or a script, I want to give every answer as a flag, so that I can r… | none | - | - |
| 22. As an agent or a script, I want to be told which flag is missing when a choice … | none | - | - |

---

Written by Flywheel from run `1-builder`.
