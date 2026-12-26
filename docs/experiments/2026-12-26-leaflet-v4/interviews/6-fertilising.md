# Interview 6-fertilising

Session `d1b782b5-57e7-4b2e-8fc3-cf2c72a91e5b`, 2026-12-26T00:25:32.684Z to 2026-12-26T01:45:04.451Z.

## Owner (played by Claude)

That spec is published and being built. You now do the interview for another issue: 6, fertilising on a schedule. Issues 5, 6 and 7 are built side by side after 2 to 4 have merged, each with its own interview at the same time as this one; the specs of 2 to 4 are in ~/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs. This issue owns fertilising in the Care section and on Today. Same rules: one question at a time with your recommendation and why, only what would really change the spec, about 4 to 6 questions; settle the rest yourself. End with INTERVIEW DONE and the list of decisions you filled in. You write the spec later. First question.

## Interviewer

**Question 1: Should fertilising come up on its own day, or wait for the next watering?**

I recommend that each plant gets its own fertilising interval in days, counted from the last time you fertilised. When that day comes, the plant waits and appears on Today together with its next watering, as one row: "Water and fertilise".

- **Why:** liquid fertiliser goes into the watering water, and on dry soil it can burn the roots. With two separate dates, Today would often say "fertilise" on Tuesday and "water" on Wednesday for the same plant.
- **What it costs in accuracy:** fertilising can come later than its interval says, by up to one watering interval. With 30 days for fertilising and 7 for watering, that makes no real difference.
- **Without a watering schedule**, there is nothing to wait for, so fertilising appears on its own day.
- **The catch:** the rule is less obvious. The plant's page has to explain it, for example "Next fertilising: with the next watering, 2026-12-30".

The simpler alternative is two independent schedules, each appearing on its own day. That fits better if you use sticks or granules, which you push into the soil at any time.

Do you fertilise with liquid in the watering can, or in some other way?

## Owner (played by Claude)

Keep it simple: two independent schedules, each due on its own day. My earlier versions worked like that. But on Today a plant stands once: when both are due, one row with both things to do.

## Interviewer

**Question 2: When both are due, how do you mark them done in that one row?**

I recommend two separate buttons under the plant's name, "Watered" and "Fertilised", each recording only its own care. After one tap the row stays, with only the other thing left to do, and it leaves the list when both are done.

- **Why not one "Done" button for both:** you often water without fertilising, when the soil needs it but the fertiliser is empty or the plant looks weak. A shared button would then record something you didn't do.
- **Undo stays clear:** each tap has its own toast and Undo, as with watering now.
- **The catch:** doing both takes two taps, and the row is taller, because two buttons don't fit beside a name on a phone. Rows with one thing to do look as they do now.
- **Where the row stands:** its place follows whichever care is later. If watering is 3 days late and fertilising is due today, the plant is in "Overdue", and each care shows its own lateness.

"Not yet" in the row's menu then becomes two entries, "Not yet: watering" and "Not yet: fertilising", so you can put off one without the other.

Are two buttons right, or do you nearly always do both together and want a single tap for that?

## Owner (played by Claude)

Two buttons, each records only its own care.

## Interviewer

**Question 3: When you set a fertilising schedule and don't know when you last fertilised, when is it first due?**

I recommend one full interval after the day you set it. With 30 days, set today, it is first due in 30 days. The field "Last fertilised" is there as with watering, and if you fill it in, the count starts from that day.

- **Why not "due today", as with watering:** there you check the soil with a finger and see whether the plant is thirsty. You can't see whether a plant was fertilised recently, and too much fertiliser burns roots, while a few weeks without it does no harm. When in doubt, waiting is the safer mistake.
- **What the page shows:** "Last fertilised: Not known yet" and the first due day. No fertilising is recorded that didn't happen. To do this, the app remembers the day you set the schedule.
- **It can be late:** because it has a real due day, it becomes overdue like any other. Only watering has the "due today, every day" rule.
- **The catch:** the two kinds of care then behave differently in this one case. The hint under the field says so: "Leave it empty if you don't know. The first time is then due in one interval."

Do you want that, or the same rule as watering, due today, so that both work alike?

## Owner (played by Claude)

Yes, one interval after the day I set it. Too much fertiliser is the worse mistake.

## Interviewer

**Question 4: Most house plants rest in winter and shouldn't be fertilised then. Should version 1 know about that?**

I recommend no: the schedule runs all year, and seasonal schedules stay a later issue, as your README says.

- **What you do instead:** in autumn you remove the fertilising schedule from plants that rest, and in spring you set it again. What was recorded stays. Or you wait until spring to set up fertilising at all.
- **Why leave it out:** a good answer covers watering too, since plants also drink less in winter, and it differs by plant and by window. Half of it, built only for fertilising, would probably be rebuilt later.
- **The catch:** it is late December now. If you set up 20 plants when this arrives, they come due from late January, in the middle of the rest period. In spring, setting a schedule again on 20 plants means opening each one.

The small alternative is one fixed rule for the whole app: nothing is due for fertilising from November to February, and whatever fell due in that time appears on 1 March. It needs no setting, but it is wrong for plants under a grow lamp or in flower in winter, such as orchids.

Should it run all year, or do you want the fixed winter pause?

## Owner (played by Claude)

All year, no winter pause; seasons are their own issue. If that was all, finish.

## Interviewer

INTERVIEW DONE

These are the decisions I filled in myself. **The first four are the ones most worth checking.**

**Worth checking**
1. **"Not yet" for fertilising is 7 days**, not the 2 days of watering. Two days suits wet soil. You put off fertilising because the plant looks weak or the bottle is empty, and that takes longer to change.
2. **Setting a schedule never makes a plant late at once.** If you remove the schedule in autumn and set it again in spring, the last fertilising is months ago. The plant is then due on the day you set it, not "150 days late", and lateness counts from there. This applies only to fertilising. Watering keeps its present rule.
3. **The interval is 1 to 365 days**, because slow-release fertiliser can last for months. Watering stays at 90.
4. **The empty Today screen changes its words**, because it now covers both kinds of care: "Nothing to do today" and "Next: water Monstera, in 2 days". Without any schedule, it says "No care schedules yet".

**Due dates**

5. With a known fertilising, the next one counts from the day you actually did it. An older day added later never moves the date back.
6. Changing the interval without a known fertilising keeps counting from the day the schedule was first set.
7. There is at most one fertilising per plant and day. Watering and fertilising never affect each other's dates.

**Today**

8. A plant is in "Overdue" when either care is late, and its place follows the later of the two. Each care that is late shows its own number of days.
9. A row with one thing to do has one button, "Watered" or "Fertilised". A row with both has both, in that order.
10. After you tap one of two buttons, the other must not slide under your finger. A double tap records only one care.
11. The toasts say which care it was, for example "Monstera fertilised.", with the same 8 seconds and Undo.

**Care section**

12. "Fertilising" comes below "Watering" and works the same way: schedule, last, next, "Fertilised", "Not yet" when due, and its own menu for another day, changing the schedule and both removals.
13. A plant can have either schedule, both or none.

**Data and neighbours**

14. Fertilising uses the tables from issue 2 as a second kind of care. The only addition is the day a schedule was set, so there is one small migration.
15. Issue 5 owns the history, and this issue doesn't touch it. Both specs have to agree that history shows fertilisings as well as waterings, whichever merges first.
16. Issue 7 owns the daily tip on Today. This issue changes only the list of plants and the empty states there.
17. Whoever merges later regenerates its own migration, as before.

**Left out**

18. There is no winter pause, no kind or amount of fertiliser, no suggested interval from the care card, and no single button for both.

I'll write the spec when you tell me to, once issues 2 to 4 have merged and I can read their code. Until then, tell me if any of these should change.

## Owner (played by Claude)

All your decisions are accepted. Issues 3 and 4 are on main (/private/tmp/claude-501/s/035199713478/scratchpad/code-main) and issue 2 is about to merge (/private/tmp/claude-501/s/035199713478/scratchpad/code-watering has it, together with 3). Read what you need there, read only, and write the spec for issue #6 to /Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/6-fertilising.md, and only that file. Same form and rules as the earlier specs in that folder: 8 to 14 stories that can be seen in the running app, exact texts, seams named, "## Open unknowns" with "None.", rules for the whole app referred to and not repeated. Issues 5 and 7 are built at the same time by other agents; their specs are being written beside yours, so agree the borders with them: which files each leaves alone, and the rule for migrations with the timestamp.
One thing we learned: GitHub's CI machine has 2 processors, and all three earlier pull requests failed there first, only because browser tests ran out of time: tests that did a lot in one go (20 species, eight plants, a 20 MB file) and tests that depend on how fast two taps follow each other. Say in Testing Decisions: keep each browser test small, set up data directly instead of through the forms where the form is not what is tested, and depend on no timing.
Re-read it once against the interview, then say SPEC WRITTEN with what you are unsure of.

## Interviewer

I've now compared the spec with those for issues 5 and 7. They fit, except that issue 5 also changes two files I had claimed as mine, so I'm adding that.

SPEC WRITTEN: `/Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/6-fertilising.md`

It has 14 stories and passes Flywheel's spec check. I re-read it against the interview, and against the specs for issues 5 and 7, which appeared while I was writing. The three now agree on who changes which files, the stored name `fertilising`, the texts the history also uses, the tip as the last thing on Today, and the migration rule.

**Changes to watering texts you already have**
1. **"Not yet" for watering** now says "Monstera is due again for watering on …". Without that, you couldn't tell which care it means when a plant has both.
2. **Removing a watering schedule** now says "Watering Monstera will no longer appear on Today", because the plant itself may still be there for fertilising.

Some of issue 2's tests have to change for these texts and for the new empty Today screen. The spec lists which ones.

**Filled in while writing**

3. **What comes next:** with one plant it names the care, as we agreed ("Next: water Monstera, in 2 days"). With several it stays "Next: Monstera and 2 more", because they may need different things.
4. **Lateness in a row with both:** it says "Watering 3 days late". A care that is only due today gets no such line, just its button.
5. **First date you enter:** if the last fertilising was unknown and you add one later, the due date can move earlier, because the app then knows more. After that, older dates never change it.

**Less sure of**

6. **A row can move after a tap:** if watering is late and fertilising is due today, tapping "Watered" moves the plant from "Overdue" to "Due today". That is correct, but it may look odd the first time.
7. **Merge order with issue 5:** it adds small changes to two dialog files in the watering folder, which this issue uses but doesn't change. If this issue's builder restructures that folder anyway, whichever merges second will have conflicts. The spec forbids moving or renaming those files.
8. **Issue 2 hadn't merged when I read it.** If its code still changes, the file names in the section about issues 5 and 7 need a quick check.
