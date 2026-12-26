# The daily tip

## Problem Statement

leaflet has care cards that explain what my plants need and why, but I read a card only when I open a plant, and mostly when something is already wrong. Most of what is on them I have never read. I want to learn about my plants a little at a time, without having to go and look for it.

## Solution

Today shows one tip a day, below the plants that need water. It is one whole piece of a care card, about a species that I have at home, with a link to my plant. The tip stays the same all day. leaflet remembers which tips it has shown, so I get something new each day until I have seen everything, and only then does it start again. When there is nothing to tell, there is no tip.

## User Stories

1. As the owner, I want to find one tip of the day on Today, below the plants that need water, so that I learn something about my plants without it getting in the way of the watering.
2. As the owner, I want tips only about species that I have at home, so that every tip is of use to me.
3. As the owner, I want a tip to say which species and what part of its care it is about, and to give the whole text of the care card, so that I understand it without opening anything.
4. As the owner, I want some tips to be about a common problem, with what I would see and what to do, so that I recognise it when it happens.
5. As the owner, I want to open the plant that a tip is about from the tip, so that I can look at it and read the whole card.
6. As the owner, I want a tip about a species of which I have several plants to name one of them and say how many more there are, so that I know it is meant for all of them.
7. As the owner, I want the tip to stay the same all day, also when I reload the page or open leaflet on another device, so that I can come back to it.
8. As the owner, I want a tip that I have not been shown yet for as long as there is one, also after days on which I did not open leaflet, so that I miss nothing.
9. As the owner, I want the tips to start again with the one shown longest ago once I have had them all, so that I am reminded of what I may have forgotten.
10. As the owner, I want what I wrote on a care card myself to come up as a tip too, so that a species I added is not left out.
11. As the owner, I want the tip to follow the care card and my plants when I change them during the day, so that it never shows a text I have corrected or a plant I no longer have.
12. As the owner, I want no tip, and nothing in its place, when no plant of mine has a care card, so that Today shows nothing that is empty.
13. As the owner, I want the tip to be there also when nothing needs water or no plant has a schedule yet, so that Today is worth opening on a quiet day.
14. As the owner, I want the tip to be readable and easy to use on my phone and on a wide screen, in light and in dark, so that I enjoy reading it anywhere.

## Implementation Decisions

The rules for the whole app are in `.agents/specs/1-plants/spec.md`, under "Rules for the whole app", and the look is in `docs/design.md`. They hold here and are not repeated. The Today screen is described in `.agents/specs/2-watering/spec.md` and the care cards in `.agents/specs/3-care-cards/spec.md`.

### What can be a tip

- A tip is one piece of a care card, word for word: the text of Light, Water, Humidity or Good to know, or one common problem. An empty part is no tip.
- The pieces come from the cards of all species of which there is at least one plant now. Shipped cards, edited cards and cards the owner wrote count the same.
- A part stays the same tip when its text is changed. A problem is recognised by its species and its "What you see": with a new "What to do" it is the same tip, with a new "What you see" it is another one. Its place on the card does not matter. Two problems on one card with the same "What you see" are one tip, and the first is shown.

### Which tip is shown

- There is at most one tip for a day. The day is today in the app's time zone, as everywhere.
- The first time Today is opened on a day, a tip is chosen and stored for that day. After that, the stored tip is shown for the rest of the day, in every tab and on every device.
- The choice is made in this order:
  1. Among the tips that have never been shown, those of another species than the last tip shown on an earlier day. One of them is picked at random.
  2. If all tips that have never been shown are of that same species, one of them is picked at random. A new tip matters more than another species.
  3. If every tip has been shown, the one that was last shown longest ago. If several were last shown on the same day, one of them is picked at random.
- Days on which Today was not opened have no tip, and nothing is lost by them.
- A stored tip shows the text that is on the card now. When its piece is no longer on the card, or there is no plant of that species any more, another tip is chosen in the same way and takes its place for that day. The replaced one then no longer counts as shown on that day.
- When there is nothing to choose from, nothing is stored. As soon as there is something, the next opening of Today shows a tip, also later on the same day.
- What was shown is remembered for the species, also after its last plant is gone. With a new plant of that species, the tips go on where they stopped.
- A tip counts as shown when Today is opened, whether or not the owner scrolls to it. When Today loads its data anew because the owner comes back to it, that counts as opening it.
- Opening other screens never chooses or stores a tip, not even when the browser loads Today in advance because a link to it is in view.
- Two openings at the same moment end with one stored tip, and both show it.
- The rule for choosing takes the pieces, what was shown before, `today` and the random pick as parameters. It reads neither the clock nor the database, and draws no random numbers itself.

### On the screen

- The tip is the last thing on Today, below the due lists, or below the message that stands there when nothing is due or there is no schedule. The distance is the same as between the other parts of the screen. On an empty day it follows the message directly and is not pushed to the bottom edge of the screen.
- It is a quiet card in the neutral colours of the theme. It uses neither terracotta, which stands for a late plant, nor red.
- From top to bottom it has:
  1. the heading "Tip of the day"
  2. a line with the species and the part: `<species> · <part>`. The species is its common name. The part is "Light", "Water", "Humidity" or "Good to know", or for a problem its "What you see". For example: "Monstera · Water" and "Monstera · Yellow lower leaves".
  3. the text: that of the part, or the problem's "What to do". It is always whole, neither cut off nor folded.
  4. the link to the plant
- The link opens the plant's page. Its text is the plant's name, for example "Monty". With more plants of the species it is `<name> and 1 more` or `<name> and 2 more`, and so on, and still one link. It names the first plant in alphabetical order, sorted as in the Plants list. Of plants with the same name it is the one added first.
- Long names and long words break and never widen the page.
- For screen readers the tip is an article named by its heading. It is not a region: the existing browser tests read the regions on Today as the groups of due plants, and they keep passing unchanged.
- A tap on "Watered" moves the tip up under the finger when the last row leaves. The guard against double taps that Today already has must also keep the second tap from opening the tip's link.
- When there is no tip, there is no heading, no hint and no empty space for it. With no plants, Today looks as it did before.
- There is no button for another tip, no way to dismiss it, no source line and no "edited by you". The whole card is one tap away.

### Data

- One new table holds which tip was shown on which day: the day, the species, which part it was, and for a problem its "What you see". The database allows one row for a day.
- It refers to the species, not to a plant, a card or a problem: saving a card writes its problems anew, so a reference to a problem would be lost. The rows of a species go with it if it is ever deleted.
- No text of a tip is stored, except the "What you see" that identifies a problem.
- The other tables do not change, and the migration only adds the table. It is empty at first.

### Working beside issues 5 and 6

Issue 5 (care history and notes) and issue 6 (fertilising) are built at the same time by other agents. Issue 6 will also work on Today, since plants can then be due for fertilising.

- **This issue owns** the tip: its component, its rules, its data functions, its table and its tests, all in new files.
- **It leaves alone**, and issues 5 and 6 may change:
  - the due lists, the messages for an empty Today and their rules (`components/watering/`, `lib/due.ts`, `lib/watering.ts`, `app/watering/`)
  - the plant's page and all its sections (`app/plants/`, `components/plant-sections/`)
- **It leaves alone** as well: the care cards and their functions (`lib/care-cards.ts`, `lib/care-card-rules.ts`, `components/care-card-form.tsx`), the plant and species functions (`lib/plants.ts`, `lib/species.ts`), the shell, the navigation and the toasts (`app/layout.tsx`, `components/main-nav.tsx`, `components/ui/toast.tsx`), and the theme (`app/globals.css`). It uses them as they are and reads what it needs with functions of its own.
- **In `app/page.tsx`** it adds one line and its import: the tip as the last thing on the screen, after whatever issue 6 makes of the lists and messages above it. If the space of the messages has to change so that the tip can follow them directly, that is the only other change there.
- **All three touch, so keep it small:** `lib/db/schema.ts` (its new table only, at the end), `drizzle/`, `docs/design.md`, the list of screens in `e2e/look.spec.ts`, and the reset between tests in `e2e/support/app.ts`. When a neighbour has added lines at the same place, both stay.
- **Migrations:** whoever merges later regenerates its own migration on top of `main`. It takes `drizzle/` exactly as it is on `main`, drops its own not yet merged migration and runs `pnpm db:generate` again. The new one must have a later timestamp in Drizzle's journal than all those on `main`. Renumbering the old file is not enough, because Drizzle silently skips a migration whose timestamp is older than the last one applied. A migration that is on `main` is never edited.

### Documentation

- `docs/design.md` gains a short part about Today: what needs care comes first, and the tip is always last.

## Testing Decisions

What makes a good test, the ports, the throwaway data and the ban on the network are as in `.agents/specs/1-plants/spec.md`. The two seams are the same, and there is no new one.

### Rules for the browser tests

GitHub's CI machine has only 2 processors. The pull requests of the three earlier issues all failed there first, only because browser tests ran out of time. Therefore:

- Each browser test is small and proves one thing, with one to three plants. None goes through all species, all parts or many days: that belongs to the rules and data functions.
- What a test needs but does not test is written directly into the test's own database, not entered through the forms: plants, species, cards, schedules, and tips shown on earlier days. The helpers for this are in a file of their own in `e2e/support/`.
- No test depends on timing: not on how fast two taps follow each other, not on a fixed pause, and not on something happening within a short time. A test waits for what the owner would see.
- The time limits in the Playwright configuration are not raised to make a test pass.

### The seams

- **Seam 1: the running app in a browser** (Playwright on Chromium, `pnpm test:e2e`, at 390 px wide).
  - Each story has at least one test. The names start with `daily tip, story <number>`.
  - No test depends on chance. A test makes the tip certain by its data: a species whose card has a single part, or a card of which all pieces but one were shown on earlier days.
  - They cover: the tip below a due plant, and below each of the messages for "nothing is due" and "no schedule"; a part and a problem, each with its whole text; the link with one, two and three plants; the same tip after a reload, with other tips to choose from; a tip never shown before one that was; the one shown longest ago when all were shown; a card the owner wrote; a text edited, a part cleared and a plant removed during the day; and no tip for a plant without a species, for a species without a card and without plants.
  - One test opens the Plants list with a link to Today in view, waits until the page has finished loading, and finds in the database that no tip was stored. This is the only browser test that looks into the database for its result, since the owner cannot see this on the screen.
  - The tests look for the tip and for its place below what is above it. They do not check the texts of the due lists and messages, which issue 6 may change.
  - The checks for contrast and sideways scrolling, in light and in dark, are extended with Today with a tip: once with a species name, a plant name and a "What you see" of the greatest length without a space, and once with a Good to know of 500 characters. The check of the wide layout includes a tip.
  - The reset between tests also empties the new table.
  - The existing tests pass unchanged.
- **Seam 2: the rules and data functions** (Vitest, part of `pnpm check`), called directly, with a real temporary SQLite file where they need data.
  - The choice, with `today` and the random pick passed in: never shown before shown; another species than last time; the same species when only it has new tips; the one shown longest ago when all were shown; days left out in between; one species only; nothing to choose from.
  - A run over many days with several species: every tip comes once before any comes twice.
  - What counts as a piece: empty parts, every part, each problem, two problems with the same "What you see", species without a plant, and cards that were shipped, edited or written.
  - The same tip after an edited text, a problem with a new "What to do", and problems in another order; another tip after a new "What you see".
  - One tip for a day when asked twice; a replaced tip; a tip that appears later on the same day; what was shown being remembered when the last plant of a species is removed and a new one is added.
  - Which plant the link names, and the count.
  - The migration, run on a database that already holds plants, schedules, waterings and cards, among them an edited one: nothing is lost or changed.

## Out of Scope

- A button for another tip, dismissing or saving a tip, and a list of earlier tips.
- Tips about species the owner does not have, and tips that are not on a care card.
- Tips chosen by season, by what is due today, or by problems the owner noted.
- Texts written, shortened or reworded by Claude or by the app.
- Reminders and notifications.
- The tip on any other screen than Today, and photos in the tip.
- Changing the texts of the shipped cards.
- Fertilising on Today (issue 6), and history and notes (issue 5).

## Further Notes

- A shipped card gives six to nine tips. With ten species that is two to three months before a tip comes back; with one species it is about a week.
- The next day's tip can be seen in the running app without waiting: start it again on the same data with a `LEAFLET_TIME_ZONE` in which it is already another day. `Pacific/Pago_Pago` and `Pacific/Kiritimati` are never on the same day.
- After this issue is merged, a tip appears at once for the plants that are already there, if their species have a card.

## Open unknowns

None.
