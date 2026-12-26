# Fertilising on a schedule

## Problem Statement

leaflet tells me when my plants need water, but not when they need fertiliser. That comes round only every few weeks, so it is even easier to lose track of than watering: I forget it for months, or I can't remember whether I did it two weeks ago and do it again. Too much fertiliser burns the roots, so guessing is the worse mistake.

## Solution

Each plant can have a fertilising schedule beside its watering schedule. The two are independent: each has its own interval, counts from the day I last did it, and is due on its own day.

The Care section of a plant's page gets a part "Fertilising" that works like "Watering". On Today a plant still stands once. When it needs both, its one row has two buttons, "Watered" and "Fertilised", and each records only its own care. A tap can be taken back with Undo, and "Not yet" puts fertilising off for a week.

## User Stories

1. As the owner, I want to set on a plant's page how many days lie between fertilising, with a message when what I typed can't be right, so that leaflet can tell me when the plant needs it.
2. As the owner, I want to say when I last fertilised a plant while I set its schedule, so that its first due date fits what I already did.
3. As the owner, I want a plant whose last fertilising I don't know to be due one interval after the day I set the schedule, so that I never fertilise too soon.
4. As the owner, I want to see a plant's fertilising schedule, the last time and the next time in the Care section, below watering, so that I can look up how it stands.
5. As the owner, I want Today to list the plants that need fertiliser too, with how late each one is, so that one list tells me everything there is to do.
6. As the owner, I want a plant that needs both water and fertiliser to stand on Today once, with a button for each, so that I deal with it in one go.
7. As the owner, I want a tap on one of the two buttons to record only that care and leave the other to do, so that I can water a plant without claiming that I fertilised it.
8. As the owner, I want to take back a wrong tap on "Fertilised" with Undo in the message that follows it, so that a slip does no harm.
9. As the owner, I want to put off fertilising for a week with "Not yet", without putting off watering, so that a weak plant or an empty bottle doesn't leave me with a list I can't finish.
10. As the owner, I want Today to say when there is nothing to do, and what comes next, for water and fertiliser together, so that I can close the app with a good conscience.
11. As the owner, I want to mark a plant as fertilised on its own page, even when it isn't due, so that its next date is right when I do it early.
12. As the owner, I want to record a fertilising on an earlier day, so that the days I forgot to tap are right too.
13. As the owner, I want to remove a plant's last fertilising after a question that names its day, so that a mistake I notice later does not spoil the next date.
14. As the owner, I want to change, remove and set again a plant's fertilising schedule, and not find the plant months late when I set it again in spring, so that I can stop for the winter without a mess afterwards.

## Implementation Decisions

The rules for the whole app are in `.agents/specs/1-plants/spec.md`, under "Rules for the whole app". The look, the order of the plant's page and the bar are in `docs/design.md`. Watering, Today, the Care section, the dialogs, the toasts and Undo are in `.agents/specs/2-watering/spec.md`. All of that holds here and is not repeated: fertilising behaves like watering, except where this spec says otherwise.

### What is different from watering

| | Watering (unchanged) | Fertilising |
| --- | --- | --- |
| Interval | 1 to 90 days | 1 to 365 days |
| "Not yet" leads to | 2 days after the tap | 7 days after the tap |
| Last time not known | due today, every day, never overdue | due one interval after the day the schedule was set, and overdue after that |
| Schedule set when the last time is long ago | overdue at once | due on the day the schedule is set, overdue only after that |

### When fertilising is due

- With a known fertilising, it is due on the day of the latest one plus the interval, but never before the day the schedule was set.
- Without one, it is due on the day the schedule was set plus the interval. Set on 2026-12-26 with an interval of 30 days, it is due on 2027-01-25.
- Changing the interval keeps the day the schedule was set. Removing a schedule and setting a new one gives a new day.
- "Not yet" works as for watering, with its own 7 days. While it counts, the due day is the later of the two. A fertilising on or after the day of the tap cancels it. When that fertilising is undone or removed, it counts again.
- Lateness counts from the due day, as for watering.
- Only the latest fertilising counts, so adding one that is older than the latest never changes the due day. The first one that becomes known can: from then on the due day follows from it.
- The two kinds of care never affect each other. A plant can have either schedule, both or none.

### Data

- Fertilising uses the schedules and care records of issue 2 with a second kind, stored as `fertilising`. There is no new table. One record per plant, kind and day holds for it as well.
- The one addition is the day on which a schedule was set. It is recorded for fertilising. It stays empty for watering, which does not use it, and for all schedules that already exist.
- The rules, data functions and server actions of watering are extended to work for a kind of care. They are not copied. What differs between the kinds, as in the table above, is written down in one place.

### Today

- A plant is on Today when at least one kind of care is due or overdue, and it is there once.
- It is under "Overdue" when at least one kind is overdue. Its place follows the kind that is later. Everything else about the order stays as it is.
- **One thing to do**: the row looks as it does now, with one button, "Watered" or "Fertilised", and how late it is in the present words, "3 days late".
- **Both to do**: the row has both buttons, below the name and the room, "Watered" first. Lateness names the care, on a line for each one that is late: "Watering 3 days late", "Fertilising 1 day late". A care that is due today has no such line.
- For screen readers the button is named `Fertilised, <name>`, like `Watered, <name>`.
- The row's menu holds "Not yet" when there is one thing to do. With both, it holds "Not yet: watering" and "Not yet: fertilising".
- A tap on a button or a "Not yet" deals only with that care. The other stays, in a row with one thing to do, at the place that its own lateness gives it. The row leaves the list when nothing is left. When the action fails, what was tapped comes back.
- After a tap on one of two buttons, the other one, or that of another row, may come to lie under the finger. The second tap of a double tap must not record anything there, nor hit Undo. The present guard against double taps is used for this.
- What an empty screen says changes in two of the three cases. "No plants yet" stays as it is.

| When | Title | Text | Button |
| --- | --- | --- | --- |
| Nothing is due | "Nothing to do today" | what comes next, see below | none |
| No plant has a schedule of either kind | "No care schedules yet" | "Open a plant and set how often it needs water or fertiliser." | "Go to plants", to `/plants` |

- What comes next is the first day on which any care is due:
  - one plant: `Next: water <name>, in 2 days`, `Next: fertilise <name>, in 2 days` or `Next: water and fertilise <name>, in 2 days`
  - several plants: `Next: <name> and 2 more, in 2 days`, as now, without naming the care. Each plant counts once.
  - "tomorrow" in place of "in 1 day", as now

### The Care section

- The part "Fertilising" stands below "Watering", as a component of its own beside the one for watering.
- Without a schedule it shows "No fertilising schedule yet" and the button "Set fertilising schedule". The button of the watering part stays "Set schedule".
- With a schedule it shows "Schedule", "Last fertilised" and "Next fertilising", in the same words as watering: "Every 30 days", "Not known yet", "2027-01-25, in 30 days", "Today".
- The buttons are "Fertilised", always there with a schedule, and "Not yet", there only when fertilising is due or overdue. For screen readers this one is named "Not yet, fertilising", because watering can have a "Not yet" on the same page.
- The menu button has the accessible name "Fertilising actions" and holds "Fertilised on another day", "Change schedule", "Remove last fertilising" (only when there is one) and "Remove schedule". The last two are red.

### The dialogs

- **Schedule**: the title is "Set fertilising schedule" or "Change fertilising schedule", the field "Days between fertilising".
- When no fertilising of this plant is recorded, there is a second field, "Last fertilised", optional and empty. Under it: "Leave it empty if you don't know. The first time is then due in one interval." A day entered there is saved as a fertilising.
- **Another day**: the title is "Fertilised on another day", with the field "Date".
- The messages for dates are those of watering. For the interval the message is "Enter a whole number from 1 to 365."
- **Remove last fertilising** asks `Remove the fertilising on <date>?`, with the text "This can't be undone."
- **Remove schedule** asks "Remove fertilising schedule?", with the text `Fertilising <name> will no longer appear on Today. Past fertilisings are kept.`
- The same question for watering now says `Watering <name> will no longer appear on Today. Past waterings are kept.`, because the plant itself may still appear there.

### Messages and Undo

| After | Toast | Undo |
| --- | --- | --- |
| "Fertilised", on Today or on the plant's page | `<name> fertilised.` | yes |
| "Not yet" for fertilising | `<name> is due again for fertilising on <date>.` | yes |
| "Not yet" for watering (changed) | `<name> is due again for watering on <date>.` | yes |
| "Fertilised on another day" | `<name> fertilised on <date>.` | yes |
| "Fertilised" or another day, when that day already has a fertilising | `<name> was already fertilised on <date>.` | no |
| Removing the last fertilising | "Fertilising removed." | no |

- "Schedule saved." and "Schedule removed." stay the same for both kinds.
- Undo works as for watering. It takes back only the tap and the care it belongs to: after "Watered" and "Fertilised" on the same plant, each toast undoes its own.

### Working beside issues 5 and 7

Issue 5 (care history and notes) and issue 7 (the daily tip) are built at the same time by other agents, from the same `main`.

- **This issue owns** the watering and fertilising parts of the Care section (`components/plant-sections/care.tsx`, `components/plant-sections/watering.tsx` and its own new part), what is in `components/watering/`, the rules and data functions in `lib/due.ts` and `lib/watering.ts`, the actions in `app/watering/actions.ts`, and the list of plants on Today with its empty states. It extends these files where they are and does not move or rename them, so that a neighbour who uses them does not lose them.
- **It leaves alone** the history section and everything about notes (issue 5), and the tip, its data and its place on Today (issue 7). It also leaves alone the photos, the care cards, the plant form, the Plants list, the shell with the bar (`app/layout.tsx`, `components/main-nav.tsx`), the place of the toasts (`components/ui/toast.tsx`) and the theme (`app/globals.css`).
- **With issue 5**: both work on the care records. This issue adds no column to them and changes only the schedules table. The history shows records of both kinds, whichever issue merges first; showing them is issue 5's work, and `fertilising` is the stored name it can rely on. When a record is added or removed there, the due day follows by itself, because it is never stored. Issue 5 also uses the shared parts in `components/watering/` and makes a small addition to two of them, the date field (`date-field.tsx`) and the dialog's form (`dialog-form.tsx`). This issue uses those two as they are and does not change them.
- **With issue 7**: both change `app/page.tsx`. Issue 7 adds its tip with one line and an import, as the last thing on the screen. This issue changes only the lists and the empty states above it, and keeps a tip that is already there, as the last thing in every state of the screen. The only regions on Today stay the groups of due plants, because the browser tests of both issues read them that way.
- **All three touch, so keep it small**: `app/page.tsx`, `lib/db/schema.ts`, `drizzle/`, `docs/design.md`, the list of screens in `e2e/look.spec.ts` and the helpers in `e2e/support/app.ts`. When a neighbour has added lines at the same place, both stay. `app/plants/[id]/page.tsx` is not changed here.
- **Migrations**: whoever merges later regenerates its own migration on top of `main`. It takes `drizzle/` as it is on `main`, keeps both sides' changes in `lib/db/schema.ts`, drops its own not yet merged migration and runs `pnpm db:generate` again. Its time in Drizzle's journal must be later than that of every migration on `main`, because Drizzle silently skips one that is older than the last one applied. So renumbering or merging the generated files by hand is not enough. A migration that is on `main` is never edited.

### Documentation

- `docs/design.md` gains, in a few lines, how a row on Today looks with one and with two things to do, and that the Care section now has both parts.

## Testing Decisions

What makes a good test, the ports, the throwaway data and the ban on the network are as in `.agents/specs/1-plants/spec.md`. The two seams are the same, and there is no new one.

GitHub's CI machine has 2 processors, and all three earlier pull requests failed there first, only because browser tests ran out of time: tests that did a lot in one go, and tests that depended on how fast two taps follow each other. So for the browser tests of this issue:

- **Each test is small.** It proves one thing with as few plants as that takes, mostly one or two. A story with several sides gets several tests. Long orders and many combinations belong to seam 2.
- **Data is set up directly.** Plants, schedules, records and a "Not yet" are written into the test's own database, and the test then opens the screen it is about. The forms and dialogs are used only where they are what is tested. The helpers for this are in a file of their own in `e2e/support/`, as for the care cards.
- **Nothing depends on timing.** There are no waits for a fixed time, and no result depends on how fast the machine is. A test waits for what the owner would see. No time limit is raised to make a test pass.
- For a double tap, the two taps carry fixed times of their own and follow each other without a wait. The result has to be right whether or not the screen has changed in between. The 8 seconds of Undo are shared with watering and not tested again.

The seams:

- **Seam 1: the running app in a browser** (Playwright on Chromium, `pnpm test:e2e`, at 390 px wide).
  - Each user story has at least one test, named "fertilising story" with its number.
  - A plant that needs both: one row and both buttons; a tap on each of them; each "Not yet"; Undo for one of the two after both were tapped; and a double tap on "Watered" that leaves fertilising to do.
  - The checks for contrast and sideways scrolling, in light and in dark, are extended with: Today with a row that has both things to do and both late, the Care section with both schedules, the open menu of fertilising, and its schedule dialog with errors. Names and rooms of 60 characters without a space are included.
  - The tests of watering keep proving what they prove. They change only where this spec changes a text ("Nothing to do today", "No care schedules yet", what comes next for a single plant, the toast after "Not yet", the question before removing a schedule), and where they read all lines of the Care section and now have to look at its watering part.
- **Seam 2: the rules and data functions** (Vitest, part of `pnpm check`), called directly, with a real temporary SQLite file where they need data.
  - The due day of fertilising with `today` passed in: from the latest one; without a known one; with a last one so long ago that the day of setting counts; after changing the interval; after removing and setting the schedule again; after the only record is removed.
  - "Not yet" with 7 days: while it counts, once its day has passed, cancelled, and back after an Undo.
  - Today with both kinds: a plant is there once, its group and place follow the later kind, the order with equal lateness, and what comes next for one plant with one or both kinds and for several plants.
  - The kinds stay apart: recording, "Not yet", Undo, removing a record and removing a schedule of one kind change nothing about the other.
  - Intervals of 1 and 365 days accepted, and 0, 366, 1.5, an empty text and words refused, with nothing saved. For watering, 90 is accepted and 91 is still refused.
  - Every rule of watering stays as it was. Its present tests pass, apart from changes in how the functions are called.
  - The new migration on a database that already holds plants, watering schedules with and without a "Not yet", and waterings: nothing is lost or changed, and every plant is due on the same day as before.

## Out of Scope

- A pause in winter and schedules by season. The schedule runs all year.
- Fertilising that waits for the next watering, and one button that records both.
- The kind, amount or strength of fertiliser, and an interval suggested by the care card.
- The history with older entries and notes (issue 5) and the daily tip (issue 7).
- Any change to when watering is due.
- Another number of days for "Not yet", and photos in the rows of Today.

## Further Notes

- After this issue is merged, no plant has a fertilising schedule until the owner sets one. Today changes only in the words listed above.
- Watering keeps its own rule from issue 2: when its schedule is set again after a long pause, the plant is overdue at once, counted from its last watering.

## Open unknowns

None.
