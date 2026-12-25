# 11. Agents that cannot work are like a forge that cannot be reached

Status: accepted · 2026-12-25

## What we saw

When Claude's login expires or the plan's limit is used up, an agent dies within seconds. Each story spent its two
retries on that and stopped, so one expired login ended a whole night's work.

## Decision

- A run that dies before it used any tool ends as lost **early**. That is no refusal and costs no retry: the same run
  is started again after 1, 2, 4, 8 and then every 15 minutes, for as long as it takes, as record 4 does for a forge.
- All agents share one login and one plan. So after such a death no agent starts on the machine until the wait is
  over. Then one goes ahead, from a story where none has died if there is one. The others follow when it has lived for
  two minutes or has ended as it should.
- All of it is worked out from the journals. Nothing new is stored.

## Cost

A story whose own setup kills its agents is tried every 15 minutes for ever instead of stopping. `flywheel status`
shows it, and the dev is told once when agents die twice in a row.

A limit that is hit in the middle of a run still costs that run one retry.

## Turned down

**Reading what the agent said** to tell a login from a limit. The words change with each version of the tool.
