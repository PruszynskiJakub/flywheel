# Species care cards

## Problem Statement

leaflet knows which plants I own and what species they are, but it teaches me nothing about them. When a leaf turns yellow or I wonder whether a spot is too dark, I still search the web, wade through long articles, and have forgotten the answer by the next time. What I learn about a species has no place in the app, and nothing tells me why a plant needs what it needs.

## Solution

Every species can have a care card, which I read on the page of a plant of that species, under "About this species". It says in a few sentences what light, water and humidity the species likes, tells me something good to know that explains why, and lists common problems: I look for what I see and unfold what to do. The 20 species that come with leaflet have finished cards, each with a link to its source. I can change any card, and write one for a species I added myself. One card serves all my plants of that species.

## User Stories

1. As the owner, I want to read on a plant's page what light, water and humidity its species likes, so that I can care for it without searching the web.
2. As the owner, I want the card to tell me something good to know about the species, so that I understand why it needs what it needs.
3. As the owner, I want to scan the common problems by what I can see on the plant and unfold only the one I have, so that I quickly find what to do.
4. As the owner, I want a finished card for each of the 20 species that come with leaflet, so that the app teaches me from the first day.
5. As the owner, I want to open the source of a card from the card itself, so that I can check the advice or read more.
6. As the owner, I want to change any part of a card and see the change on the plant's page, so that the card says what I have learned with my own plants.
7. As the owner, I want to add and remove common problems on a card, so that it lists what really happens to my plants.
8. As the owner, I want a card I changed to say that it was edited by me, so that I never take my own words for those of the source.
9. As the owner, I want to be invited to write a care card when a plant's species has none, so that I can keep what I know about a species I added myself.
10. As the owner, I want to save a card with only the parts I can fill in and see only those, so that I can start with one sentence.
11. As the owner, I want all plants of a species to show the same card, so that I write or change it only once.
12. As the owner, I want a message next to whatever is wrong in the card form, with everything I typed still there, so that I can fix it without starting again.
13. As the owner, I want to cancel changing a card and find it as it was, so that trying something out costs me nothing.
14. As the owner, I want the page of a plant without a species to have no care card section, so that I am not nagged about a plant I cannot identify.
15. As the owner, I want the card and its form to be readable and easy to use on my phone and on a wide screen, in light and in dark, so that I can read it standing next to the plant.

## Implementation Decisions

The rules for the whole app hold here and are not repeated: see "Rules for the whole app" in `.agents/specs/1-plants/spec.md`, and `docs/design.md` for the look, the order of the plant's page and how a section is added.

### The section on the plant's page

- It is section 4 of the plant's page, a component in a file of its own in `components/plant-sections/`, with one line in the page. It has the heading "About this species".
- **The plant has no species:** there is no section and no hint.
- **The species has no card:** the section shows `No care card for <species> yet.`, with the common name in it, and the button "Write a care card".
- **The species has a card:** the parts follow in this order, each under its own heading. An empty part is left out together with its heading.
  1. "Light", "Water" and "Humidity", each with a small icon, always open
  2. "Good to know", always open
  3. "Common problems": one line for each problem with what you see. Tapping it unfolds what to do, and tapping again folds it. All are folded at first, and several can be open at the same time.
  4. The source, in small muted text
  5. The button "Edit card"
- The parts are headings and paragraphs, not a description list. The existing browser tests read the plant's details as the only description list on the page, and they keep passing unchanged.
- The source line is one of these. The source's name is a link when the card has one, and it opens in a new tab.

| Card | Source line |
| --- | --- |
| shipped and not edited, or written by the owner | "Source: RHS" |
| shipped and edited | "Based on: RHS, edited by you" |
| without a source | no line |

### The card

- A card belongs to a species, not to a plant, and a species has at most one. Removing a plant leaves the card in place.
- The parts, all plain text without formatting:

| Part | Length |
| --- | --- |
| Light, Water, Humidity | up to 300 characters each |
| Good to know | up to 500 characters |
| Common problems | up to 5, each with what you see (up to 80) and what to do (up to 300) |
| Source name | up to 60 characters |
| Source link | up to 500 characters |

- Every part is optional, but a card has at least one of the first five. A source alone is not a card.
- A problem always has both halves. Problems keep the order in which they were entered.
- Texts are cleaned as everywhere in the app, so a line break becomes a space. Lengths count the cleaned text.
- Each part and each problem is stored on its own, not as one block of text. The daily tip (issue 7) will show single pieces of cards.
- The app stores whether a card came with leaflet and whether the owner has edited it. Saving a shipped card marks it as edited only when something in it, the source included, really changed. Once edited it stays edited.
- A later version of leaflet may correct shipped cards by a migration. Such a migration never touches a card that the owner has edited or written. This rule is written down next to the tables in the schema.
- A card cannot be deleted, and there is no way back to the shipped text.

### The 20 shipped cards

- They come with a migration and are matched to the species by its name key, not by a row number.
- Each has all five parts, two to five common problems, and a source with a name and an `https://` link.
- Each card has exactly one source: a page about that species or its genus from an institution that can be trusted on plants, such as the Royal Horticultural Society, a botanic garden or a university extension service. Shops and content farms are not sources.
- Everything on the card, Good to know included, is supported by that one page. The builder opens and reads each page while writing the card. When a page cannot be opened, another source is used. Nothing is written from memory.
- The texts are written fresh in leaflet's own words, not copied or lightly reworded from the source.
- They are in plain English for someone who is not a gardener, with metric units, and they say why where the source does. For example: "Bright, indirect light. Direct midday sun burns the leaves."
- Each part and each problem makes sense when read alone, without the rest of the card and without "see above". Good to know names the species or makes clear what it is about.
- Water is described in words, by how the soil should feel. There is no suggested number of days: the interval belongs to issue 2.
- The cards say nothing about whether a plant is poisonous or irritating, not even in passing.
- The pull request lists the 20 species with their source links, so that the owner can review the texts against them.

### The form

- Writing and changing a card use the same form on a page of its own, `/plants/<id>/care-card`. Its title is "Write a care card" when the species has none, and "Edit care card" otherwise.
- Under the title it says `This card is shown on all your <species> plants.`, with the common name in it.
- The fields, in order: "Light", "Water", "Humidity", "Good to know", the group "Common problems", then "Source name" and "Source link". When editing, they hold what is saved now, and each can be cleared.
- Each problem has the fields "What you see" and "What to do" and a button to remove it, with the accessible names "Remove problem 1", "Remove problem 2" and so on. The button "Add problem" adds an empty one at the end and is not there when there are five. Removing a problem in the form asks nothing, since nothing is changed until the card is saved.
- A problem with both halves empty is ignored when saving.
- The fields accept text that is too long and show the error on saving. They have no placeholders.
- The buttons are "Save card" and the link "Cancel". Both lead back to the plant's page. After saving, it shows the toast "Care card saved."
- The error messages are:

| Field | When | Message |
| --- | --- | --- |
| Light, Water, Humidity, What to do | longer than 300 characters | "Use 300 characters or fewer." |
| Good to know, Source link | longer than 500 characters | "Use 500 characters or fewer." |
| What you see | longer than 80 characters | "Use 80 characters or fewer." |
| Source name | longer than 60 characters | "Use 60 characters or fewer." |
| What you see | empty, while What to do is filled in | "Say what you see." |
| What to do | empty, while What you see is filled in | "Say what to do." |
| Source name | empty, while Source link is filled in | "Name the source of this link." |
| Source link | not a complete address starting with `http://` or `https://` | "Enter a link that starts with http:// or https://." |
| the whole form | none of the five parts is filled in | "Fill in at least one part." |

- All errors are shown at once, each next to its field, announced to screen readers, and the first wrong field gets the focus. The error about the whole form stands above the buttons. It is not shown when a problem is only half filled in, since that has its own message.
- The server makes the same checks, refuses more than five problems, and never saves or shows a link of any other kind than `http://` or `https://`.
- An unknown plant gives "Plant not found", also when the plant was removed elsewhere while the form was open; nothing is saved then. For a plant without a species, the address leads to the plant's page.
- A card is saved for the species that the form named, even when the plant was given another species elsewhere in the meantime.

### Working beside issues 2 and 4

Issues 2 (watering and due today) and 4 (plant photos) are built at the same time by other agents. This issue stays within its own section, form, actions, data functions and tests, all in new files.

- **It leaves alone:** the header, the navigation and `/` (`app/layout.tsx`, `app/page.tsx`), the list (`app/plants/page.tsx`, `components/plant-list.tsx`, `components/leaf.tsx`), the plant form, its actions and removal (`components/plant-form.tsx`, `app/plants/actions.ts`, `components/plant-actions.tsx`), the other sections of the plant's page, the plant and species functions (`lib/plants.ts`, `lib/species.ts`), the theme (`app/globals.css`), `docs/design.md`, and all migrations that are already on `main`.
- The `Plant` that a section receives does not hold the species' id. The care card functions find the species through the plant's id themselves; `Plant` is not changed for this.
- **It adds to these shared places, and only its own lines:** the section's line in `app/plants/[id]/page.tsx`, its tables in `lib/db/schema.ts` (the tables for species and plants stay as they are), its toast in `lib/flash.ts`, its screens in `e2e/look.spec.ts`, and its part of the reset between tests in `e2e/support/app.ts`. When a neighbour has added lines at the same place, both stay, and the sections keep the order in `docs/design.md`.
- **Migrations:** the neighbours add migrations too. Whoever merges later regenerates its own migrations on top of `main`, the hand-written one with the card texts included, and never changes one that is on `main`. The regenerated ones must also have a later time in Drizzle's journal than all those on `main`: Drizzle silently skips a migration that is older than the last one applied.

## Testing Decisions

The two seams of issue 1 stay, with the same rules for ports, data folders and the network. No new seam is added. A good test does what the owner would do and checks what the owner would see.

- **Seam 1: the running app in a browser** (Playwright).
  - Each story has at least one test. The names start with `care cards, story <number>`, so that they are not mistaken for the stories of issue 1.
  - They cover: reading a shipped card; unfolding and folding a problem; the source link's address and that it opens in a new tab, without following it; changing every part; adding a problem, up to five, and removing one; the source line before and after an edit; saving without a change, which does not say "edited by you"; writing a first card with one part for a species the owner added; two plants of one species showing the same change; each error message with the typed text kept; Cancel; no section without a species; and the form's address for an unknown plant and for a plant without a species.
  - Story 4 is tested by opening a plant of each of the 20 species and finding its card with all five parts and its source.
  - The automatic checks for contrast and sideways scrolling, in light and in dark, also cover: the plant's page with a card and an unfolded problem, the page with the invitation, the card form with five problems, and the form with errors. They include a species name of 60 characters and a card text without a space.
  - The check of the wide layout includes the card and its form.
  - Tests share a database within a worker, so each test starts with the 20 shipped cards as they were shipped and no others, even after a test that edited one.
- **Seam 2: the rules and data functions** (Vitest), against a real temporary SQLite file.
  - All 20 starter species have a shipped card, complete and within the limits, with two to five whole problems, an `https://` source, and not marked as edited.
  - The migrations, run on a database from issue 1 that already holds plants and a species the owner added, keep all of them, give the 20 cards, and give the owner's species none.
  - Cleaning, limits and every error; whole, half and empty problems; more than five problems being refused; links such as `javascript:` being refused.
  - A shipped card is marked as edited after a real change and not after saving it unchanged, and stays marked; a card the owner wrote is never shown as edited.
  - A card stays when its last plant is removed.
- No test opens a source link, since tests do not use the network. That the texts are true, and not copied, is checked by reading them in the pull request, not by a test.

## Out of Scope

- Whether plants are poisonous to pets or people. It gets an issue of its own.
- Claude writing or improving cards inside the app.
- The daily tip (7). This issue only stores the cards so that it can use single pieces.
- Suggesting a watering or fertilising interval (2, 6), and advice by season as a feature of its own.
- Deleting a card, going back to the shipped text, and a history of changes.
- Changing the order of problems, more than one source for a card, formatting, and pictures on a card.
- A list of all cards, a page for a species, searching in cards, and a place for cards in the navigation.
- Changing, deleting or listing species.

## Further Notes

- The texts are the larger part of this issue. Reading 20 sources needs web access while building; the app and its tests do not need it.
- The daily tip will use only what is stored here, so a piece that makes no sense alone would make a bad tip later.
- "RHS" in the examples of the source line stands for whatever name the card's source has.

## Open unknowns

None.
