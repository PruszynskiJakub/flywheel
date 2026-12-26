# Watering and due today

## Problem Statement

leaflet knows which plants I have, but not when they need water. I still carry that in my head: I forget one plant and water another twice, and overwatering is what kills them. When I open the app it shows me a list of everything I own, while on most days I have one question: what needs water now?

## Solution

leaflet opens on a new screen, Today. It lists the plants that need water, the most overdue first, and I mark each one with a single tap that is easy to take back. When the soil is still wet I say "Not yet" and the plant comes back in two days. When nothing is due, it tells me so and what comes next.

Each plant's page gets a Care section, where I set how many days lie between waterings, see when the plant was last watered and when it is due next, and correct mistakes. The next watering always counts from the day I actually watered. A bar takes me between Today and Plants.

## User Stories

1. As the owner, I want leaflet to open on a list of the plants that need water, with the longest overdue first and how late each one is, so that I know at once what to do and where to start.
2. As the owner, I want to switch between Today and Plants with a bar that is on every screen, so that both are always one tap away.
3. As the owner, I want to set on a plant's page how many days lie between waterings, with a message when what I typed can't be right, so that leaflet can tell me when it needs water.
4. As the owner, I want to say when I last watered a plant while I set its schedule, so that its first due date fits what I already did.
5. As the owner, I want a plant whose last watering I don't know to be due today, so that I check its soil instead of trusting a made-up date.
6. As the owner, I want to see a plant's schedule, its last watering and its next one in the Care section of its page, so that I can look up how it stands.
7. As the owner, I want to mark a plant as watered with one tap on Today and see it leave the list, so that I can work through my plants quickly.
8. As the owner, I want to take back a wrong tap with Undo in the message that follows it, so that hitting the wrong row with wet hands does no harm.
9. As the owner, I want to say "Not yet" when the soil is still wet and have the plant come back in two days, so that I neither overwater it nor record a watering that didn't happen.
10. As the owner, I want Today to say when nothing needs water, and which plant comes next and when, so that I can close the app with a good conscience.
11. As the owner, I want Today to tell me what to do when I have no plants or no schedules yet, so that an empty screen is not a dead end.
12. As the owner, I want to mark a plant as watered on its own page, even when it isn't due, so that its next date is right when I water it early.
13. As the owner, I want to record a watering on an earlier day, so that the days I forgot to tap are right too.
14. As the owner, I want to remove a plant's last watering after a question that names its day, so that a mistake I notice later does not spoil the next date.
15. As the owner, I want to change or remove a plant's schedule, so that it keeps up with what the plant needs, or stops when I no longer want it.
16. As the owner, I want Today to be up to date when I come back to a page I left open, so that I never water by an old list.

## Implementation Decisions

The rules for the whole app are in `.agents/specs/1-plants/spec.md`, under "Rules for the whole app", and the look, the order of the plant's page and how to add a section are in `docs/design.md`. They hold here and are not repeated. The code of issue 1 on `main` is the example for forms, errors, confirmations and tests.

### When a plant is due

- A plant with a schedule has a due day. A plant without one is never due and never on Today.
- The due day is worked out each time from what is recorded. It is never stored.
- With a known watering, the due day is the day of the latest watering plus the interval. Watered on 2026-12-01 with an interval of 7 days, it is due on 2026-12-08.
- With no known watering, the plant is due today, every day, until a watering is recorded. It is never overdue.
- "Not yet" is recorded with the day it was tapped and the day it leads to, 2 days later. While it counts, the due day is the later of the two: the one worked out above, and the day it leads to.
- "Not yet" stops counting when the latest watering is on or after the day it was tapped. When that watering is undone or removed, it counts again.
- For a plant with no known watering, "Not yet" keeps it off Today until the day it leads to. From then on it is due today again, and still never overdue.
- A plant is overdue when its due day is before today, by the number of days in between. For a plant that was put off, lateness therefore counts from the day "Not yet" led to.
- Changing the interval works the due day out anew from the latest watering. It records no watering and leaves "Not yet" as it is.

### Data

- **Schedule**: for one plant and one kind of care, the interval in whole days, from 1 to 90, and the last "Not yet" (the day it was tapped and the day it leads to), if there is one. A plant has at most one schedule of a kind.
- **Care record**: for one plant and one kind of care, the day it was done, and an id of its own. The database allows one record per plant, kind and day.
- The only kind now is watering. The kind is stored from the start because issues 5 (history) and 6 (fertilising) are built side by side on this data and should not have to reshape it. This is a deliberate exception to the rule that nothing is prepared in advance. Nothing else is prepared for them.
- Both belong to the plant, and the database deletes them with it. The plants and species tables do not change.
- Removing a schedule removes its "Not yet" with it. The care records stay, and count again when a schedule is set later.
- The migration adds the new tables only. Existing plants have no schedule afterwards.

### Navigation

- The bar has two links, each with an icon and a word: "Today" at `/` and "Plants" at `/plants`. It is on every screen, forms and "Plant not found" included.
- On a phone it is fixed to the bottom, above the device's own bottom edge area. On a wide screen it is in the header, across from the name "leaflet".
- The current destination is marked by more than colour alone, and for screen readers. All addresses under `/plants` belong to Plants. There is no count on Today.
- The bar never covers content, the last button of a form, or a toast. On a phone, toasts appear above it.
- `/` no longer sends to `/plants`; it is the Today screen. The name "leaflet" in the header still links to `/`. No other address changes.

### The Today screen

- The title is "Today".
- There are two groups with the headings "Overdue" and "Due today". A group without plants is left out.
- "Overdue" has the longest overdue first. Plants equally late, and all plants in "Due today", are in alphabetical order by name, sorted as in the Plants list. Plants with the same name are in the order they were added.
- A row shows the leaf from the Plants list, the name, the room under it when there is one, and in "Overdue" also "1 day late" or "3 days late". At its end are the button "Watered" and a small menu button that holds "Not yet". Tapping the rest of the row opens the plant.
- Lateness uses the terracotta token, always with the words, and never red. Names and rooms too long for the row are cut off with an ellipsis; the lateness and the buttons never are.
- For screen readers, the buttons say which plant they belong to: `Watered, <name>` and `More for <name>`.
- "Watered" records a watering for today, and the row leaves the list. "Not yet" puts the plant off, and the row leaves the list.
- After a row leaves, the next one moves into its place. A double tap on "Watered" must not water that next plant as well.
- What an empty screen says:

| When | Title | Text | Button |
| --- | --- | --- | --- |
| Nothing is due | "Nothing to water today" | `Next: <name>, in 2 days` | none |
| No plant has a schedule | "No watering schedules yet" | "Open a plant and set how often it needs water." | "Go to plants", to `/plants` |
| There are no plants | "No plants yet" | "Add your first plant to get started." | "Add your first plant", to `/plants/new` |

- The line about what comes next says "tomorrow" in place of "in 1 day". When several plants share the next day, it names the first in alphabetical order: `Next: <name> and 2 more, in 2 days`.
- There is no list of the coming days.

### The Care section

- It is the third part of the plant's page, with the heading "Care" and in it a part "Watering". Issue 6 adds fertilising below that. It is a component of its own in `components/plant-sections/`, and watering is a component of its own within it.
- Without a schedule it shows "No watering schedule yet" and the button "Set schedule", and nothing else.
- With a schedule it shows:
  - "Schedule": "Every 7 days", or "Every day" for 1.
  - "Last watered": the day, or "Not known yet".
  - "Next watering": the due day and how far away it is: "2026-12-30, in 4 days", "2026-12-27, tomorrow", "2026-12-23, 3 days late" or "2026-12-25, 1 day late". When it is due today, only "Today".
- These three are not marked up as a description list. The existing browser tests read the plant's details as the only one on the page.
- The button "Watered" is always there with a schedule. The button "Not yet" is there only when the plant is due or overdue.
- A menu button with the accessible name "Watering actions" holds "Watered on another day", "Change schedule", "Remove last watering" (only when there is a watering) and "Remove schedule". The last two are red.

### The dialogs

- **Schedule**: the title is "Set watering schedule" or "Change watering schedule". The field "Days between waterings" is empty for a new schedule and holds the present interval when changing. It brings up the number keys on a phone.
- When no watering of this plant is recorded, the dialog has a second field, "Last watered", optional and empty, with the placeholder and the "Today" button of the date field in the plant form. Under it: "Leave it empty if you don't know. The plant is then due today." A day entered there is saved as a watering.
- **Another day**: the title is "Watered on another day", with one required field "Date", empty, with the same placeholder and "Today" button. A day before the date acquired is allowed.
- Both have the buttons "Save" and "Cancel". On an error the dialog stays open, with the message at the field and everything typed still there. The messages are:

| Field | When | Message |
| --- | --- | --- |
| Days between waterings | empty, or not a whole number from 1 to 90 | "Enter a whole number from 1 to 90." |
| Date | empty | "Enter a date as YYYY-MM-DD." |
| Date, Last watered | not a real day as `YYYY-MM-DD` | "Enter a date as YYYY-MM-DD." |
| Date, Last watered | after today | "The date can't be in the future." |

- An older day added with "Watered on another day" never moves the due day back, because only the latest watering counts.
- **Remove last watering** asks `Remove the watering on <date>?`, with the text "This can't be undone." and the buttons "Cancel" and "Remove". It removes exactly the watering it names. The due day is then what it was before that watering.
- **Remove schedule** asks "Remove watering schedule?", with the text `<name> will no longer appear on Today. Past waterings are kept.` and the same buttons.

### Messages and Undo

- The toasts are:

| After | Toast | Undo |
| --- | --- | --- |
| "Watered", on Today or on the plant's page | `<name> watered.` | yes |
| "Not yet", on Today or on the plant's page | `<name> is due again on <date>.` | yes |
| "Watered on another day" | `<name> watered on <date>.` | yes |
| "Watered" or another day, when that day already has a watering | `<name> was already watered on <date>.` | no |
| Saving a schedule | "Schedule saved." | no |
| Removing a schedule | "Schedule removed." | no |
| Removing the last watering | "Watering removed." | no |

- A toast with "Undo" stays for 8 seconds. Undo takes back only the tap it belongs to, also when others came after it, and also from another screen. It works once: the toast closes and the plant is back where it was.
- Undoing a watering removes that record, and only that one. Undoing "Not yet" brings back the "Not yet" from before it, if there was one. If what it would take back is already gone or replaced, Undo changes nothing and gives no error.
- When an action or an Undo fails and there is no dialog open, "Something went wrong. Please try again." appears as a toast and the row stays or comes back.
- When a plant or its schedule was removed elsewhere in the meantime, "Watered" and "Not yet" save nothing. Today then shows the present list, and the plant's page shows its present state or "Plant not found".

### Staying up to date

- Today and the plant's page load their data anew when the owner comes back to the tab or the app, so the list also fits a new day.
- "Today" in every action is the day on the server at the moment of the tap, in the app's time zone, not the day on which the page was opened.

### Working beside issues 3 and 4

Issue 3 (species care cards) and issue 4 (plant photos) are built at the same time by other agents.

- **This issue owns**: the Today screen (`app/page.tsx`), the shell with the bar (`app/layout.tsx`), the place of the toasts (`components/ui/toast.tsx`), and the Care section.
- **It leaves alone**: the plant form with its two pages and its actions (`components/plant-form.tsx`, `app/plants/new`, `app/plants/[id]/edit`, `app/plants/actions.ts`), the Plants list (`app/plants/page.tsx`, `components/plant-list.tsx`), the leaf (`components/leaf.tsx`), the plant's own section (`components/plant-sections/details.tsx`), the plant and species functions (`lib/plants.ts`, `lib/species.ts`), the plants and species tables, and the theme's colours (`app/globals.css`). It uses them as they are. Its own rules, data functions and server actions go into files of their own.
- **All three touch, so keep it small**: `app/plants/[id]/page.tsx` (one line for the section and its import), `lib/db/schema.ts` (new tables only, at the end), `drizzle/`, `docs/design.md`, and the list of screens in `e2e/look.spec.ts`.
- **Photos**: Today's rows use the leaf component from the Plants list as it is on `main`, and show the leaf for every plant, also when issue 4 is already there. Photos on Today are a later change.
- **Components**: when a neighbour has already added the same shadcn/ui component, such as the dialog, the one on `main` stays.
- **Migrations**: whoever merges later regenerates its own migration on top of `main`. It takes `drizzle/` as it is on `main`, drops its own not yet merged migration and runs `pnpm db:generate` again. Renumbering the old file is not enough: Drizzle skips a migration whose timestamp is older than the last one applied. A migration that is on `main` is never edited.

### Documentation

- `docs/design.md` gains the navigation bar, what terracotta now stands for (a plant that is late, besides the empty list), and that fertilising is added to the Care section below watering.

## Testing Decisions

What makes a good test, the ports, the throwaway data and the ban on the network are as in `.agents/specs/1-plants/spec.md`. The two seams are the same, and there is no new one:

- **Seam 1: the running app in a browser** (Playwright on Chromium, `pnpm test:e2e`, at 390 px wide).
  - Each user story has at least one test, and its name says which story it proves.
  - Tests make a plant due or overdue the way the owner can: by setting a schedule with a "Last watered" day in the past, counted from the app's own today. The app gets no switch for changing the date.
  - Undo is tested for the right one of two taps in a row, for "Not yet", and after going to another screen.
  - A double tap on "Watered" with two plants due waters one plant.
  - Story 16 is proven with a second tab that waters a plant while the first is in the background.
  - The checks for contrast and sideways scrolling, in light and in dark, are extended with: Today with overdue and due plants, each of its three empty states, a toast with Undo, the Care section with and without a schedule, its open menu, the schedule dialog with errors, and the dialog for another day. Names and rooms of 60 characters without a space are included.
  - On a phone, the bar covers neither the last button of the plant form nor a toast. On a wide screen it is in the header.
  - Two tests of issue 1 change, both in the tests of the list: the one that `/` and the name "leaflet" lead to `/plants` gets the new behaviour, and the one that taps the link "Plants" on the plant's page looks for it in the page's content, because the bar now has a link of that name too. The others pass unchanged.
- **Seam 2: the rules and data functions** (Vitest, part of `pnpm check`), called directly, with a real temporary SQLite file where they need data.
  - The due day, with `today` passed in: counted from the latest watering; due, overdue by one and by several days, not yet due; no known watering; across the end of a month, a year and a leap February.
  - "Not yet": while it counts, once its day has passed, tapped again, cancelled by a watering on the same day, not cancelled by an older one, and back after that watering is removed; and all of it for a plant with no known watering.
  - The order and the groups of Today, and which plants come next.
  - One watering per plant and day; adding an older one; removing the last one; Undo when its record is already gone or its "Not yet" was replaced.
  - Schedules with 1 and 90 days accepted, and 0, 91, 1.5, an empty text and words refused, with nothing saved.
  - Removing a schedule keeps the waterings. Removing a plant deletes its schedule and its waterings.
  - The new migration on a database that already holds plants and species of issue 1: nothing is lost or changed, and no plant has a schedule.

## Out of Scope

- Fertilising (issue 6), including its own "Not yet", and the full history with older entries and notes (issue 5). Until then, only the latest watering can be removed once its toast is gone.
- The daily tip (issue 7), which will be placed on Today. No room is reserved for it now.
- Suggesting an interval from the species or its care card, and a schedule in the plant form.
- Schedules by weekday or by season.
- Another number of days for "Not yet", watering several plants with one tap, and how much water a plant needs.
- A look ahead at the coming days, reminders and notifications, and a count on the Today tab.
- Showing schedules or due days in the Plants list, and photos on Today.

## Further Notes

- Issues 5 and 6 start from this issue's data: 5 shows the care records and adds notes to them, 6 adds a second kind of care with the same rules.
- After this issue is merged, Today says "No watering schedules yet" for the plants that are already there, until the first schedule is set. That is intended: no interval is made up for them.
- The first time many schedules are set without a "Last watered" day, all those plants are due today at once. That is intended too.

## Open unknowns

None.
