# 14. Every agent chooses from the dev's skills

Status: accepted · 2026-12-26

## What we saw

Flywheel shipped two skills of its own, `code-review` and `open-pr`. They were copies of the dev's that had fallen behind,
and in the 40 runs of the leaflet-v4 experiment no agent loaded either. Nothing had told the agents to look.

## Decision

- Flywheel ships no skills. The machine config names folders: `skills: [~/skills/engineering]`. A folder is a skill or
  holds skills, so a new one in it is there from the next run on.
- Every agent gets all of them, whatever its role, and chooses by each skill's own description. No code, prompt or
  config says which skill belongs to which role or step.
- The first message lists them all with what each says of itself, read from the folder, and tells the agent to choose by
  its situation and again when that changes. It also says what holds when nobody is there to ask: take the way you would
  recommend; a yes that a skill waits for is a no; what is handed over stays as the system prompt says.
- A run has no issue tracker and opens no PR. What a skill would put there, and its plans and worktrees, go into the
  run's folder.
- A skill marked `disable-model-invocation` is for people, and is left out.
- Each run works with a copy in its folder, so an edit does not reach a run that is under way.

## Cost

- Whether the right skill is used depends on its description. When one is missed, that is the place to mend.
- Whether an agent looks for a skill at all depends on the model. One review was run eight times on the same commit: each of
  the four on Sonnet 5.6 loaded `code-review`, none of the four on Sonnet 5.5 did. On three real stories 12 of 13 runs loaded
  a skill; the one that did not was the reviewer on 5.5. The short names `opus` and `sonnet` move to another model without
  notice, so the machine config should give full names.
- Descriptions compete with the prompt. Builders loaded `to-slices` and `implement-spec` only once the prompt left room for
  that way of working ([record 15](0015-a-large-spec-is-sliced-and-checked-first.md)).
- Agents see skills they have no use for, a few lines each.
- The skills are written for work with a person at hand. The first message bends them; it cannot make each one fit.
- Two machines may work with different skills. What a run had is in its folder.

## Turned down

**A list for each role, or skills named at each step.** It has to guess the situation beforehand, and to be kept up with
every new skill.

**Copies in this repo.** That is what fell behind.
