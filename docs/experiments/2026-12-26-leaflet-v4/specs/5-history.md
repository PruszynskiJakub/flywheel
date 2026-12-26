# Care history and notes

## Problem Statement

leaflet knows every watering I recorded, but shows me only the last one. When a plant gets yellow leaves I want to know whether I watered it three times that week, and I can't see it. A wrong watering further back can't be corrected either. And what I notice about a plant has no place at all: that it was repotted, that it has a new leaf, that I moved it away from the radiator. I remember that something was done, but not when.

## Solution

Each plant's page ends with a new section, History and notes. It lists what happened to the plant, day by day, newest first. Care is a quiet line, and my notes stand out. I add a note with one tap, with today already filled in, and can write one about an earlier day. I can edit and remove my notes, and remove any watering that is wrong, not only the last. The page shows the latest days, and I can ask for more.

## User Stories

1. As the owner, I want to add a note to a plant with today already filled in, so that writing down what I see right now takes only a moment.
2. As the owner, I want to give a note an earlier day, so that I can record what I forgot to write down.
3. As the owner, I want a message next to the field when a note can't be saved, with everything I typed still there, so that I can fix it without writing it again.
4. As the owner, I want a note I have begun to stay open when I tap beside the dialog, so that a slip of the finger does not cost me the text.
5. As the owner, I want waterings and notes together in one list by day, newest first, so that I can see what happened before a plant changed.
6. As the owner, I want my notes to stand out from the waterings and to be shown in full, with the line breaks I typed, so that I find them among many waterings and can read them at once.
7. As the owner, I want the page to show the latest days and more when I ask, so that a long history does not get in the way and is still all there.
8. As the owner, I want to change the text or the day of a note, so that a mistake does not stay.
9. As the owner, I want to remove a note after a question, and be able to back out of it, so that only the notes I want are left and none is lost by a wrong tap.
10. As the owner, I want to remove any watering, not only the last one, after a question that names its day, so that the history shows what I really did.
11. As the owner, I want to be told when removing a watering affects the next one, and to see the new date right away, so that the change does not surprise me.
12. As the owner, I want to write and read notes on a plant without a watering schedule, and still see its past waterings, so that the history does not depend on a schedule.
13. As the owner, I want the section to say when nothing is recorded yet and let me add the first note, so that I know what it is for.

## Implementation Decisions

The rules for the whole app are in `.agents/specs/1-plants/spec.md`, under "Rules for the whole app". The look, the order of the plant's page and how to add a section are in `docs/design.md`. Schedules, care records and how the next watering is worked out are in the spec of issue 2, `.agents/specs/2-watering/spec.md`. All of this holds here and is not repeated.

### Data

- **Note**: an id, the plant, the day it is about, and the text. It is one new table. The database deletes a plant's notes with the plant. A plant can have several notes on one day.
- The care records stay as they are. No existing table changes. A note is not tied to a care record: removing one leaves the other.
- A note never changes when a plant is due.
- **The text** is 1 to 1000 characters. Before saving, blank lines and spaces at its start and end are removed, and every kind of line break becomes the same one, counted as one character. Everything inside stays as it was typed, line breaks, empty lines and double spaces included. This is an exception to the rule that several spaces become one. The limit counts characters as the owner sees them typed, in the same way as the other limits in the app.
- The text is plain text. Nothing in it is ever treated as formatting, as a link or as HTML.
- **The day** is any real day up to and including today. A day before the date acquired is allowed.

### The section

- It is the last section of the plant's page, with the heading "History and notes" and the button "Add note" beside it. It is there for every plant, with or without a schedule.
- With nothing recorded, it shows "Nothing recorded yet." under the heading and the button.
- It lists the days on which something happened, newest first. A day has a heading: "Today", "Yesterday", or the day as `YYYY-MM-DD`.
- Within a day, care comes first, then the notes in the order in which they were written. A note that is edited keeps its place in that order, also when it moves to another day.
- **Care** is one small line in muted text: "Watered". It is as quiet as a line can be while its text still meets the contrast rule.
- **A note** shows its whole text in normal size and in the normal text colour, with its line breaks. It is not folded. A long word or web address breaks and never widens the page.
- It shows only care and notes. The date acquired, "Not yet", changes of the schedule and photos are not in it.
- Each entry has a menu button at its end. For a note its accessible name is `Actions for the note of <day>`, and it holds "Edit" and "Remove". For a watering it is `Actions for care on <day>: Watered`, and it holds "Remove". `<day>` is the same text as in the heading. "Remove" is red.
- At first, the latest 10 days are listed. When there are older ones, the button "Show more" is below them and adds the next 20 days with each tap. A day is always shown whole. The button is gone when nothing older is left.
- Adding, editing or removing an entry keeps the days that are already shown. When a saved note is about a day further back than the list reaches, the list is extended to that day, so that the owner sees the note. Opening the page anew shows the latest 10 days again.
- The section is not marked up as a description list, because the plant's details are the page's only one. Its accessible name is exactly "History and notes".
- The page already loads its data anew when the owner comes back to it. That covers this section, and nothing is added for it.

### Fertilising

Issue 6 is built at the same time and records fertilising in the same care records. So that the order in which the two are merged does not matter, this issue already knows both kinds:

| Kind in the care records | Line | Question | Toast |
| --- | --- | --- | --- |
| `watering` | "Watered" | `Remove the watering on <date>?` | "Watering removed." |
| `fertilising` | "Fertilised" | `Remove the fertilising on <date>?` | "Fertilising removed." |

- `fertilising` is the stored name of the kind, as the spec of issue 6 has it. A day with both shows "Watered", then "Fertilised", each as a line with its own menu.
- These words are in one place in the code. Nothing else about fertilising is part of this issue, and nothing in the app creates such a record before issue 6 is there.

### The note dialog

- Adding and editing use the same dialog, with the title "Add note" or "Edit note", the fields "Note" (several lines) and "Date", and the buttons "Save" and "Cancel".
- For a new note, "Note" is empty and has the focus, and "Date" holds today, as it is at the moment the dialog opens. "Date" is the field from the watering dialogs, with its placeholder and its "Today" button. When editing, both hold what is saved.
- On a phone, "Save" and "Cancel" can be reached with the longest note in the field.
- As long as nothing was changed, the dialog closes like the others: with "Cancel", with a tap beside it, or with Escape. Once something was changed, only "Save" and "Cancel" close it. "Cancel" drops the text without asking.
- On an error the dialog stays open, with each message at its field, all of them at once, and everything typed still there. The messages are:

| Field | When | Message |
| --- | --- | --- |
| Note | empty, or only spaces and line breaks | "Enter a note." |
| Note | longer than 1000 characters | "Use 1000 characters or fewer." |
| Date | empty, or not a real day as `YYYY-MM-DD` | "Enter a date as YYYY-MM-DD." |
| Date | after today | "The date can't be in the future." |

- The field accepts text that is too long and does not cut it off.
- When saving fails for another reason, "Something went wrong. Please try again." is shown in the dialog, as in the other dialogs.
- When the note was removed elsewhere while it was being edited, saving shows "This note was removed in the meantime." in the dialog. The text stays there, so that the owner can copy it. When the plant was removed, "Plant not found" appears.

### Removing

- Removing a note asks "Remove this note?", and removing care asks the question from the table above. The buttons are "Cancel" and "Remove".
- The text under the question is "This can't be undone." When the record is the latest of its kind and the plant has a schedule for that kind, it continues: "The next watering will be worked out anew." or "The next fertilising will be worked out anew."
- It removes exactly the entry the question was about. When that one is already gone, it ends the same way, without an error.
- After removing care, the Care section on the same page and Today follow at once. How the next day is worked out is not changed by this issue.
- "Remove last watering" in the Care section stays as it is.
- After removing an entry, the keyboard focus goes to "Add note", because the button that had it is gone.

### Toasts

- "Note added.", "Note changed.", "Note removed.", and the ones for care above. None of them has an Undo: a question comes first.

### Working beside issues 6 and 7

Issue 6 (fertilising) and issue 7 (daily tip) are built at the same time by other agents. Issue 6 owns the Care section, everything about schedules and care, and how fertilising appears on Today. Issue 7 owns the tip and its place on Today. This issue stays within its own section, dialog, rules, data functions, server actions and tests, all in new files.

- **It leaves alone**: Today (`app/page.tsx`, `components/watering/today-list.tsx`), the Care section (`components/plant-sections/care.tsx`, `components/plant-sections/watering.tsx`), the watering functions, rules and actions (`lib/watering.ts`, `lib/due.ts`, `app/watering/actions.ts`), the shell and the toasts (`app/layout.tsx`, `components/ui/toast.tsx`), the plant form, the Plants list, the photos, the care cards, and the theme (`app/globals.css`).
- **Its own way to the care records**: it reads and removes them with functions of its own, for all kinds, and does not use `removeWatering` from issue 2. Issue 6 may change the watering functions without touching this issue. When removing, the server checks that the record belongs to the plant whose page is open.
- **It uses, and neither moves nor renames**: the parts in `components/watering/` for a dialog's form, the date field, the question before removing, and simple toasts. Two of them need a small addition that leaves the watering dialogs as they are: the date field (`date-field.tsx`) takes an optional day to start with, and the form (`dialog-form.tsx`) also moves the focus to a wrong field of several lines. It changes nothing else there. Issue 6 owns and extends the files in `components/watering/` and does not move them. When both have changed the same file, both changes stay.
- **All share, so it adds only its own lines**: `app/plants/[id]/page.tsx` (one line for the section, in last place, and its import), `lib/db/schema.ts` (its table, at the end), `drizzle/`, `docs/design.md`, and the list of screens in `e2e/look.spec.ts`. When a neighbour has added lines at the same place, both stay.
- **Migrations**: whoever merges later regenerates its own migration on top of `main`. It takes `drizzle/` as it is on `main`, drops its own not yet merged migration, keeps both sides' tables in `lib/db/schema.ts` and runs `pnpm db:generate` again. The new migration must have a later `when` in `drizzle/meta/_journal.json` than all those on `main`: Drizzle skips an older one without a word, and the table would be missing in a database that already has the others. Renumbering the old file or merging the generated files by hand is not enough. A migration that is on `main` is never edited.

### Documentation

- `docs/design.md` gains a short part on this section: care is quiet, notes stand out, and a new kind of care needs its words there.

## Testing Decisions

What makes a good test, the ports, the throwaway data and the ban on the network are as in `.agents/specs/1-plants/spec.md`. The two seams are the same, and there is no new one.

**The browser tests must pass on a slow machine.** GitHub's CI machine has 2 processors. The first pull requests of issues 2, 3 and 4 all failed there, only because browser tests ran out of time. So for the browser tests of this issue:

- Each test is small: it proves one thing, with one or two plants. A story may have several tests.
- Plants, schedules, care records and notes that a test only needs to be there are written straight into the test's own database, before the page is opened. Forms are used only where the form is what is tested. The functions for this go into a file of their own, `e2e/support/history.ts`, because issues 6 and 7 write theirs at the same time.
- No test depends on time: no fixed waiting, no taps that must follow each other within a certain time, and no check that something happens fast enough. A test waits for what the owner would see.
- Long lists, limits and combinations are tested at seam 2, not in the browser.
- The time limits in the Playwright configuration are not raised for these tests.

The seams:

- **Seam 1: the running app in a browser** (Playwright on Chromium, `pnpm test:e2e`, at 390 px wide).
  - Each user story has at least one test. Its name starts with "history story" and the number.
  - Story 4 is tested with a tap beside the dialog and with Escape, once with nothing changed and once with text typed.
  - Story 7 is tested with 31 days written into the database: 10 are shown, then 30, then all 31, and the button is gone.
  - Story 11 is tested by the text of the question and by the Care section after removing the latest watering, and by the shorter text for an older one.
  - A day with a watering, a fertilising and two notes, written into the database, shows all four in the right order.
  - A note with HTML in it is shown as it was typed.
  - The checks for contrast and sideways scrolling, in light and in dark, are extended with: the section with nothing recorded, the section with care and notes and "Show more", the open menu of a note, the note dialog with errors, and the question before removing the latest watering. They include a note with a word of 1000 characters without a space.
  - The tests of the earlier issues pass unchanged.
- **Seam 2: the rules and data functions** (Vitest, part of `pnpm check`), called directly, with a real temporary SQLite file where they need data.
  - Cleaning a note: spaces and blank lines at the ends, line breaks from different systems, and everything inside kept. 1000 and 1001 characters, emoji included. The rules for the day, with `today` passed in.
  - Putting the history together: days newest first, care before notes, notes in the order they were written, an edited note keeping its place, "Today" and "Yesterday" across the end of a month and a year.
  - How many days are shown: 10 days or fewer, one more than 10, one more than 30, a day with many entries counted once, and the list extended for an older note.
  - Adding, changing and removing notes. Changing one that is gone, and adding one to a plant that is gone, saves nothing.
  - Removing care: the right record only, one that is already gone, one that belongs to another plant, and the next watering afterwards. When the question mentions the next watering: the latest with a schedule, an older one, and the latest without a schedule. The same for fertilising.
  - Removing a plant deletes its notes. Removing a watering leaves the note of that day, and the other way round.
  - The new migration on a database that already holds plants, photos, care cards, schedules and care records: nothing is lost or changed, and there are no notes.

## Out of Scope

- Recording or scheduling fertilising (issue 6), and the daily tip (issue 7).
- Showing only notes, searching the history, and looking at the notes of all plants together.
- Writing a note from Today or from the Plants list.
- Changing the day of a watering. The owner removes it and adds the right one with "Watered on another day".
- Undo after removing, and a warning when "Cancel" drops a text.
- Pictures in notes, formatting, tags and links.
- Averages, charts, and hints drawn from the history.
- Export of the history.

## Further Notes

- After this issue is merged, all waterings recorded since issue 2 are in the history, without anything being done for it.
- In a year, a plant that is watered every week has about 50 waterings and perhaps 5 notes. That is why care is quiet and notes are not.

## Open unknowns

None.
