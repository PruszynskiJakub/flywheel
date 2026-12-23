# 7. A run ends in one of four ways

Status: accepted · 2026-12-23

## What we saw

In the MVP the core knows that runs have processes, deadlines, silence and three result files, and joins
them with the run's status to work out what happened.

## Decision

To the kernel a **run** has a role, a cause and one end: `finished` (with an outcome and a revision),
`reviewed` (with the findings still open), `asked`, or `lost` (died, ran past its deadline, went silent).

- A supervisor outside the kernel owns the process. It enforces the deadline and the silence limit, reads
  what the agent commands left, and reports the end once.
- The **cause** says why the run exists (first, continue, review, findings, repair, resumed), and the
  briefing is written from it. A retry keeps the cause of the run it replaces, so a lost repair is
  retried as a repair.
- The reviewer gives findings, never a verdict. Code decides from what is open.
- Harness and runner are the supervisor's business. Pi needs no change to the kernel.

## Cost

The reason a run was lost reaches the kernel only as text. The run's own folder holds the detail.
