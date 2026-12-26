# Interview 5-history

Session `4c40367d-358f-4524-a138-a1df28919c52`, 2026-12-26T00:25:32.684Z to 2026-12-26T01:45:01.185Z.

## Owner (played by Claude)

That spec is published and being built. You now do the interview for another issue: 5, care history and notes. Issues 5, 6 and 7 are built side by side after 2 to 4 have merged, each with its own interview at the same time as this one; the specs of 2 to 4 are in ~/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs. This issue owns the section History and notes on the plant page. Same rules: one question at a time with your recommendation and why, only what would really change the spec, about 4 to 6 questions; settle the rest yourself. End with INTERVIEW DONE and the list of decisions you filled in. You write the spec later. First question.

## Interviewer

**Question 1: What is a note: something you add to a watering, or something you can write on any day?**

I recommend that a note stands on its own: a day and a text, whether or not you watered that day. "New leaf", "repotted in a bigger pot", "brown tips, moved it away from the radiator". History then shows notes and waterings together in one list, newest day first.

- **Why:** most of what is worth remembering about a plant doesn't happen while you water it. If a note had to hang on a watering, you'd have nowhere to write "repotted", or you'd record a watering that never happened, and that would move the next due date.
- **Together where it matters:** a note written on a day you also watered appears under that same day, so "watered, soil was still damp" reads as one entry.
- **Side by side:** notes get their own table, and the care records from issue 2 stay as they are. Issue 6 builds on those same records at the same time, so neither issue gets in the other's way.
- **The catch:** removing a watering leaves that day's note in place, because the two aren't tied together. I think that's what you'd want.

Does a note with its own day suit you, or do you mainly want to comment on a particular watering?

## Owner (played by Claude)

A note stands on its own, with a day and a text.

## Interviewer

**Question 2: How do you write a note, and which day does it get?**

I recommend an "Add note" button at the top of History and notes. It opens a dialog with a text field and a date that is already set to today and can be changed to an earlier day.

- **Why today is filled in here, but not for "Date acquired":** there, you were entering plants you had owned for years, so today would usually have been wrong. A note is nearly always about what you see right now, so one less field to fill in makes it more likely that you write it.
- **The text:** required, up to 1,000 characters, and line breaks are kept. It is plain text, with no formatting.
- **Several notes on one day** are allowed, in the order you wrote them. Unlike a watering, a second note adds something.
- **Where you can write one:** only on the plant's page. A note button on Today would add a third action to rows that already hold "Watered" and "Not yet".
- **The catch:** noticing something while you water from Today means opening the plant first, which is one more tap.

Is the plant's page enough, or do you want to be able to write a note straight from Today as well?

## Owner (played by Claude)

The plant's page is enough, with today filled in.

## Interviewer

**Question 3: How much of the history should the plant's page show, and should notes stand out from waterings?**

After a year, a plant watered weekly has about 50 waterings and perhaps 5 notes. In one plain list, your notes would drown.

I recommend one list, where waterings are quiet and notes are prominent:

- **A watering** is a single small line: the day and "Watered".
- **A note** shows its whole text in normal size under its day.
- **The section shows the latest 10 days** on which something happened, with a "Show more" button below that adds the next 20 each time. History is the last section on the page, so it can grow without pushing anything else down.
- **A "Notes only" switch** above the list hides the care records. It appears once the plant has both notes and care records.

- **Why not two separate lists:** the value is in seeing them together, such as "yellow leaves" right after three waterings in one week.
- **Why no graphs or averages:** "you water it every 9 days on average" is tempting, but it is a feature of its own and can come later from the same data.
- **The catch:** "Notes only" is one more control. Without it, finding when you last repotted a plant means tapping "Show more" several times.

Do you want one list with "Notes only", or is the list alone enough for version 1?

## Owner (played by Claude)

One list with waterings quiet and notes prominent, and Show more. No Notes only switch in version 1.

## Interviewer

**Question 4: What can you correct in the history?**

I recommend a small menu on every entry, with different options for the two kinds:

- **A note** can be edited, both text and day, and removed after a confirmation.
- **A watering** can be removed after a confirmation that names its day. This now works for any watering, not only the latest. If the day was wrong, you remove it and add the right one with "Watered on another day", which issue 2 already has.
- **The due date** follows by itself, because it is always worked out from the latest watering. When you remove the latest one, the confirmation also says that the next watering date will change.

- **Why waterings can't be edited:** changing a day can collide with another watering on that day and can move the due date. Removing and adding is two steps for something rare, with nothing new to learn.
- **What happens to issue 2's menu item:** "Remove last watering" in the Care section would then do the same as the history. I'd leave it where it is, because issue 6 is changing the Care section at the same time.
- **The catch:** removing can't be undone, for notes as well. The confirmation is the only safety net, as it is for plants.

Is removing enough for waterings, or would you want to change their day directly?

## Owner (played by Claude)

Removing is enough for waterings. If that was all, finish.

## Interviewer

INTERVIEW DONE

These are the decisions I filled in myself. **The first four are the ones most worth checking.**

**Worth checking**
1. **A slip of the finger can't lose a note.** Once you have typed something, tapping outside the dialog doesn't close it; only "Cancel" or "Save" does. Cancel drops the text without asking, in line with our rule of no warnings.
2. **History works without a schedule.** You can write notes on any plant. Past waterings stay visible, and can be removed, after you remove a schedule.
3. **Fertilising appears in the same list**, as quiet as watering. History shows every kind of care record, each with its own word, such as "Watered" or "Fertilised". Issues 5 and 6 are built side by side, so whichever merges second makes sure fertilising shows up here.
4. **Only care and notes are in the history.** The date acquired, "Not yet" taps, schedule changes and photo changes are not.

**The list**

5. Entries are grouped by day, newest first. Within a day, care comes first, then notes in the order you wrote them.
6. Days are shown as `YYYY-MM-DD`, like everywhere else, with "Today" and "Yesterday" in words.
7. "Show more" counts days, not entries, so a day is never cut in half. It disappears when there is nothing older. When you open the page again, you see the latest 10 days again.
8. With nothing recorded, the section shows one short line and the "Add note" button.
9. A long note is shown in full, not folded.

**Notes**

10. Spaces and empty lines at the start and end are removed, and everything inside stays as you typed it. Capitals, emoji and line breaks are fine. A web address is plain text, not a link.
11. A future day is refused with the same message as elsewhere. A day before the date acquired is allowed.
12. Adding and editing use the same dialog, with errors at the field and nothing lost. Short toasts confirm adding, saving and removing. There is no Undo, because the removal question comes first.
13. A note never changes a due date.

**Removing a watering**

14. The question mentions the changed next watering only when it is the latest one and the plant has a schedule.
15. If the watering was already removed elsewhere, the list just refreshes, without an error.

**Data and neighbours**

16. Notes get one new table. They belong to the plant and are deleted with it. Tables from earlier issues don't change.
17. This issue adds one section to the plant's page, in last place. It doesn't touch Today, the Care section, the plant form, the Plants list or the care cards.
18. As before, whichever issue merges later regenerates its own migration on top of `main`.

I'll write the spec when you ask for it, once issues 2 to 4 have merged and I can read the code. Until then, tell me if any of these should change.

## Owner (played by Claude)

All your decisions are accepted. Issues 3 and 4 are on main (/private/tmp/claude-501/s/035199713478/scratchpad/code-main) and issue 2 is about to merge (/private/tmp/claude-501/s/035199713478/scratchpad/code-watering has it, together with 3). Read what you need there, read only, and write the spec for issue #5 to /Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/5-history.md, and only that file. Same form and rules as the earlier specs in that folder: 8 to 14 stories that can be seen in the running app, exact texts, seams named, "## Open unknowns" with "None.", rules for the whole app referred to and not repeated. Issues 6 and 7 are built at the same time by other agents; their specs are being written beside yours, so agree the borders with them: which files each leaves alone, and the rule for migrations with the timestamp.
One thing we learned: GitHub's CI machine has 2 processors, and all three earlier pull requests failed there first, only because browser tests ran out of time: tests that did a lot in one go (20 species, eight plants, a 20 MB file) and tests that depend on how fast two taps follow each other. Say in Testing Decisions: keep each browser test small, set up data directly instead of through the forms where the form is not what is tested, and depend on no timing.
Re-read it once against the interview, then say SPEC WRITTEN with what you are unsure of.

## Interviewer

Issues 6 and 7 now have specs too, so I'm lining up the borders with them.

SPEC WRITTEN: `/Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/5-history.md`

It has 13 stories and passes Flywheel's spec check. I re-read it against the interview and against the specs for issues 6 and 7. The borders agree: which files each leaves alone, the stored name `fertilising`, and the migration rule with the timestamp. Your CI lesson is in Testing Decisions.

**Differs a little from the list you accepted**

1. **Fertilising works in either merge order.** I had said whoever merges second makes it show up. Now this issue knows the word "Fertilised" from the start, so nobody has to remember that step.
2. **The question about the latest watering** says "The next watering will be worked out anew." I had said the date "will change", but if a "Not yet" still counts, it can stay the same.

**Added while writing, so please check**

3. **A note about an old day:** the list extends to that day after you save, so the note doesn't seem to have vanished.
4. **A note removed elsewhere while you edit it:** the dialog says so and keeps your text, so you can copy it.
5. **Escape:** once you have typed something, it no longer closes the dialog either, just like a tap outside.
6. **An edited note** keeps its place in the writing order, even when you move it to another day.

**Less sure of**

7. **Shared dialog files:** this issue makes small additions to two files that issue 6 owns, the date field and the dialog form. The issue 6 spec allows others to use those files but doesn't mention these changes. A small merge conflict is possible, and the spec says to keep both sides.
8. **Many menu buttons:** every watering gets its own, so up to 10 or more are on screen at once. That is what we agreed, but whether the waterings still look quiet is best judged in the running app.
