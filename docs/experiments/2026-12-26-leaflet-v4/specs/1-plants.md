# App shell and plants

## Problem Statement

I have a home full of plants and no single place that knows which ones I own, what species they are, which room they stand in and how long I have had them. Everything else I want from leaflet (watering, care cards, photos, history) hangs on a plant, so without that list none of it can start. And I want to open the app because it is pleasant to look at, not because I have to: calm, botanical and warm, not a grey admin panel.

## Solution

leaflet opens on my phone or computer and shows my plants, grouped by room. I add a plant with nothing more than a name and can say its species, its room and the day I got it. I can open a plant, change it, or remove it for good. The app comes with 20 common house plant species to pick from, and I can add any other. It looks like off-white paper with deep green, follows my light or dark setting, and is comfortable on a phone.

This first issue also lays the foundation that six later issues build on: the project itself, the theme, the data store, the way the plant's page grows, and the tests.

## User Stories

1. As the owner, I want opening leaflet to take me straight to my plants, with a friendly invitation to add the first one when there are none, so that I know at once where I am and what to do.
2. As the owner, I want to add a plant by giving only its name, so that entering all the plants I already own is quick.
3. As the owner, I want to find a species by typing part of its common or its Latin name, so that I can pick the right one whichever name I remember.
4. As the owner, I want to add a species that is not in the list from the plant form, and find it there the next time, so that I can record any plant I own.
5. As the owner, I want a species typed with other capitals or spaces, or by its Latin name, to be recognised as the one already in the list, so that I never get the same species twice.
6. As the owner, I want the room field to suggest rooms I already use and to accept a new one, so that my plants end up together under the same room.
7. As the owner, I want to enter the day I got a plant, or fill in today with one tap, or leave it empty, so that no wrong date is recorded for plants I have had for years.
8. As the owner, I want a message next to each field that is wrong, with everything I typed still there, so that I can fix it without starting again.
9. As the owner, I want to land on the plant's page with a short message after I add it, so that I see that it was saved and how.
10. As the owner, I want my plants grouped by room, with those without a room last, so that I can find a plant by where it stands.
11. As the owner, I want each plant in the list as a row with a small leaf, its name and its species, so that I can tell my plants apart at a glance, even two with the same name.
12. As the owner, I want to tap a row and see everything I recorded about that plant on its own page, so that I can look it up.
13. As the owner, I want to change or clear anything I recorded about a plant, so that it stays right when I move it or learn its species.
14. As the owner, I want to remove a plant for good after a question that names it, so that my list shows only plants I still have.
15. As the owner, I want to back out of removing a plant and find it unchanged, so that one wrong tap costs me nothing.
16. As the owner, I want a friendly page with a way back to my plants when I open an address of a plant that does not exist, so that an old link is not a dead end.
17. As the owner, I want every screen to be readable and easy to use on my phone and on a wide screen, in light and in dark as my device is set, so that I can use leaflet anywhere at any time of day.
18. As the owner, I want my plants to still be there after the app has been stopped and started again, so that I can trust it with them.

## Implementation Decisions

### Rules for the whole app

These hold for this issue and every later one. Later specs refer to them.

**Stack**

- Next.js with the App Router and TypeScript in strict mode. Pages are server components and changes go through server actions. There is no separate API.
- One SQLite file, accessed through Drizzle. The app applies the committed migrations itself when it opens the database. Foreign keys are switched on for every connection.
- Pages read the data at request time. Building the app never opens the database.
- It will be self-hosted on a small server with a real disk. Nothing may depend on a hosting platform's own services.
- There is no login in version 1.
- The versions of Node and pnpm are pinned in the repo, and CI uses the same ones.

**Data**

- Everything the app stores is in one data folder: `data/` by default, or the folder in the setting `LEAFLET_DATA_DIR`. It holds the database, and later the photos.
- What belongs to a plant goes with it. Removing a plant deletes everything attached to it: the database enforces this for rows, and files on disk are deleted too. A species does not belong to a plant and stays.
- Each issue creates only the tables and columns it needs. Nothing is prepared in advance for later issues.
- Texts are cleaned before they are saved: spaces at the ends are removed and several spaces in a row become one. Length limits count the cleaned text.
- Two species names, or two room names, are the same when they differ only in capitals or spaces. For this comparison all spaces are ignored, so "Snake Plant", "snake  plant" and "Snakeplant" are one. It works for letters outside English as well.
- The server checks every submitted form, whatever the browser has already checked.

**Dates**

- A date is a plain day, shown and entered as `YYYY-MM-DD`.
- "Today" follows one time zone for the whole app: the one in the setting `LEAFLET_TIME_ZONE`, or the machine's own when it is not set. Rules about dates take `today` as a parameter and never read the clock themselves.

**Look**

- shadcn/ui in the Nova style on the Base UI base, with Lucide icons.
- Calm, botanical and warm. Light: an off-white paper background, deep green as the primary colour, soft warm greys for muted text and borders. Dark: the same family on a deep warm dark background, not pure black, with a lighter green as primary.
- Terracotta is a sparing accent with a theme token and a foreground token of its own. It is not shadcn's `accent` token, which components use for hovered rows and menu items; that one stays a soft neutral. Terracotta is never used for errors, and it must be easy to tell from the red.
- Red is only for removing and for errors.
- All of this is theme tokens, defined once for light and once for dark. Screens use tokens only, so later screens get the look for free.
- Light or dark follows the device. There is no switch.
- All text meets WCAG AA contrast in both schemes, muted text, placeholders and error messages included.
- The font ships with the app as an installed package. It is not fetched from the network when building or running.

**Screens**

- Phone first, at 390 px wide. On a wide screen the content stays in one centred, readable column. Nothing scrolls sideways, even with the longest allowed names.
- The app is in English, and so are the species names that come with it.
- Forms show an error next to its field and keep everything that was typed. Leaving a half-filled form gives no warning.
- Short confirmations appear as toasts in the one place the shell has for them.
- When saving or removing fails for a reason that is not the owner's mistake, the message is "Something went wrong. Please try again." and what was typed stays.
- While a form is being saved its button is disabled, so a double tap does not save twice.

**Navigation**

- Version 1 has two destinations: Today at `/` and Plants at `/plants`. A bar with both, at the bottom on a phone and at the top on a wide screen, arrives with issue 2. Care cards are reached from a plant and have no destination of their own.

**The plant's page**

- It is one scrolling page without tabs. Its order is fixed:
  1. Photo (issue 4)
  2. Name, species, room, date acquired and the actions menu (issue 1)
  3. Care: watering (issue 2), then fertilising (issue 6)
  4. About this species: the care card (issue 3)
  5. History and notes (issue 5)
- Each section is a component in its own file, and the page only lists the sections in order. An issue adds its section with its own file and one line in the page.
- There are no empty placeholders and no "coming soon" for sections that do not exist yet.

### What this issue sets up

- The commands from `AGENTS.md`, under exactly those names. `pnpm dev` and `pnpm start` work right after setup. `pnpm start` builds and serves the production version. Both use the port in `FLYWHEEL_PORT_BASE`, or 3000.
- A GitHub Actions workflow that runs on every pull request and on `main`: the setup, `pnpm check` and `pnpm test:e2e`. Flywheel waits for it, so it must be part of this issue's pull request.
- The shell: a header with the name "leaflet" that links to `/`, the content column, light and dark, and the place for toasts. There is no navigation bar in this issue.
- `docs/design.md`, short, with three things: the look and what each colour is for, the order of the plant's page, and how to add a section to it. `AGENTS.md` is protected and is not changed.
- `README.md` gains how to run the app and the two settings.

### Data

- **Species**: a common name of 1 to 60 characters, and an optional Latin name. The database allows each common name only once, by the comparison rule above.
- **Plant**: a name of 1 to 60 characters, an optional species, an optional room of up to 60 characters, an optional date acquired, and when it was added. Several plants may have the same name.
- A room is only a text on the plant. There is no list of rooms to manage: a room exists as long as a plant uses it.
- The starter species come with a migration. There are no sample plants. The 20 species are:

| Common name | Latin name |
| --- | --- |
| Aloe vera | Aloe vera |
| Boston fern | Nephrolepis exaltata |
| Chinese money plant | Pilea peperomioides |
| Dragon tree | Dracaena marginata |
| English ivy | Hedera helix |
| Fiddle-leaf fig | Ficus lyrata |
| Golden pothos | Epipremnum aureum |
| Heartleaf philodendron | Philodendron hederaceum |
| Jade plant | Crassula ovata |
| Monstera | Monstera deliciosa |
| Moth orchid | Phalaenopsis amabilis |
| Parlour palm | Chamaedorea elegans |
| Peace lily | Spathiphyllum wallisii |
| Prayer plant | Maranta leuconeura |
| Rattlesnake plant | Goeppertia insignis |
| Rubber plant | Ficus elastica |
| Snake plant | Dracaena trifasciata |
| Spider plant | Chlorophytum comosum |
| Weeping fig | Ficus benjamina |
| ZZ plant | Zamioculcas zamiifolia |

### Addresses

- `/` sends to `/plants`. Issue 2 takes over `/`; no other address changes then.
- `/plants` is the list, `/plants/new` the form for a new plant, `/plants/<id>` the plant's page, `/plants/<id>/edit` the form for changing it.
- An unknown plant, on its page or its edit form, gives a "not found" response: the title "Plant not found", the text "It may have been removed." and the link "Back to plants". The same page appears when a plant was removed elsewhere while its edit form was open and is then saved.

### The list

- The title is "Plants", with the button "Add plant".
- Plants are grouped under a heading for each room. Rooms are in alphabetical order. Plants without a room come last, under "No room".
- Within a room, plants are in alphabetical order by name. Plants with the same name are in the order they were added. Sorting ignores capitals and is natural: "Fern 2" comes before "Fern 10".
- A row shows a small leaf placeholder at the start, the name, and under it the species' common name in muted text. Without a species there is only the name. The whole row opens the plant. Issue 4 puts the photo where the leaf is.
- Names too long for a row are cut off with an ellipsis. The plant's page shows them in full.
- The date acquired is not in the list. There is no search and no filter.
- With no plants, the list shows the title "No plants yet", the text "Add your first plant to get started." and the button "Add your first plant", which replaces "Add plant".

### The form

- Adding and editing use the same form on a page of its own. The titles are "Add plant" and "Edit plant", the buttons "Add plant" and "Save changes". A "Cancel" link goes back to the list, or to the plant when editing.
- The fields, in order: "Name", "Species", "Room", "Date acquired". Only the name is required. When editing, they hold what is saved now, and every optional field can be cleared.
- **Species** is a searchable field over all species. It matches any part of the common or the Latin name, ignoring capitals, and shows both names in the suggestions. When what is typed is no existing species, the list offers `Add "<typed text>"`.
- Text that was typed but not picked counts when it matches an existing species. It is first compared with the common names, then with the Latin names, by the comparison rule. With a match, the plant gets that species, which keeps its saved spelling.
- Typed text that matches no species never becomes one by itself. The owner must pick a suggestion or tap `Add "<typed text>"`. Saving without that shows an error at the field, saves nothing and keeps the text. Changing the text after tapping `Add` undoes that choice.
- A species added with `Add "<typed text>"` gets that text as its common name and no Latin name. The server compares it with the existing species once more when saving, and uses the existing one if there is a match.
- An empty species field means the plant has no species.
- A new species is saved together with the plant, and only when the plant is saved.
- **Room** suggests the rooms in use and accepts any other text. When another plant already uses the same room by the comparison rule, the plant takes that spelling. When no other plant uses it, the spelling just typed is saved, so a room with one plant can be respelled.
- **Date acquired** is a text field with the placeholder "YYYY-MM-DD", empty for a new plant, with a "Today" button beside it that fills in today's date. Any real day up to and including today is accepted.
- The fields do not cut off text that is too long. They accept it and show the error on saving.
- The error messages are:

| Field | When | Message |
| --- | --- | --- |
| Name | empty, or only spaces | "Enter a name." |
| Name, Species, Room | longer than 60 characters | "Use 60 characters or fewer." |
| Species | matches no species, and was neither picked nor added | "Pick a species from the list, or add this one." |
| Date acquired | not a real day as `YYYY-MM-DD` | "Enter a date as YYYY-MM-DD." |
| Date acquired | after today | "The date can't be in the future." |

- A field shows one message at a time. For a species that is too long, it is the one about the length.
- All errors in the form are shown at once, each next to its field and announced to screen readers as belonging to it.
- After adding, the new plant's page opens with the toast "Plant added." After editing, the plant's page opens with the toast "Changes saved."

### The plant's own section

- It shows the name as the page's title, then "Species" with the common name and, when there is one, the Latin name, then "Room" and "Date acquired". An empty field is left out together with its label.
- A link "Plants" leads back to the list.
- The actions menu is a button with the accessible name "Plant actions". It holds "Edit" and "Remove", with "Remove" in red.
- "Remove" opens a confirmation with the title `Remove <name>?` with the plant's name in it, the text "This can't be undone." and the buttons "Cancel" and "Remove".
- After removing, the list opens with the toast "Plant removed." Removing a plant that is already gone ends the same way.

## Testing Decisions

A good test does what the owner would do and checks what the owner would see. It does not know how the code is organised. Nothing is mocked. There are no tests of single components and no screenshot comparisons. The repo has no tests yet, so the ones written here are the example for later issues.

There are two seams, for this issue and for every later one:

- **Seam 1: the running app in a browser** (Playwright on Chromium, `pnpm test:e2e`). The tests use the production version of the app on a real server with a throwaway database, at 390 px wide.
  - Each user story has at least one test, and its name says which story it proves.
  - The species field is tested in all its ways: picking a suggestion, typing a match without picking it, adding a new species, and saving half-typed text such as "Monst". The last shows the error, keeps the text and saves neither a plant nor a species.
  - Story 18 is proven by stopping the server and starting it again on the same database.
  - Every screen is checked automatically for WCAG AA contrast and for sideways scrolling, in light and in dark: the empty list, the list with plants, the form, the form with errors, the plant's page, the open actions menu, the open confirmation and "Plant not found". The checks include names of 60 characters without a space.
  - One test at a wide size checks that the layout holds together.
- **Seam 2: the rules and data functions** (Vitest, part of `pnpm check`), called directly, against a real temporary SQLite file where they need data.
  - Cleaning texts, comparing species and room names, sorting and grouping, and the date rules with `today` passed in.
  - Creating, reading, changing and removing plants; typed species text that matches an existing species by common or Latin name; typed text without a match being refused, with no species created; a species added on purpose being created once; the species staying when its plant is removed.
  - The migrations on an empty database, giving exactly the 20 starter species, and opening the same database a second time without changing it.
  - From issue 2 on, each new migration is also run on a database that already holds plants, and nothing is lost.

Several agents run tests on the same machine at the same time, so for both seams:

- A test run uses only the ports it is given: the ten that start at `FLYWHEEL_PORT_BASE`. `pnpm dev` and `pnpm start` use the first, the test server the second, so tests can run while the app is open. When the port is taken, the run fails and does not test whatever is already there.
- Each run creates its own temporary data folder and deletes it afterwards. Tests refuse to start when the data folder is the repo's `data/`.
- No test needs the network. Only installing packages and Chromium does. Next.js telemetry is off.

## Out of Scope

- Everything in the later issues: watering and due today (2), care cards (3), photos (4), history and notes (5), fertilising (6), the daily tip (7). This includes the Today screen and the navigation bar.
- Changing, deleting or listing species, and giving a Latin name to a species the owner added. A misspelt species stays in the list.
- Managing rooms, renaming a room for all its plants at once, and facts about a room such as its light.
- Archiving plants, and undoing a removal.
- Searching or filtering the list. The app is planned for fewer than 40 plants.
- A login, hosting, backups and export.
- A light and dark switch, other settings screens, and other languages.

## Further Notes

- Issues 2 to 4 are built side by side after this one, and 5 to 7 side by side after those. The order of the plant's page and the one-file-per-section rule exist so that they do not get in each other's way.
- The project setup, the CI workflow, the theme and `docs/design.md` are part of this issue, but they are not user stories. They are done when they are as described under Implementation Decisions.
- A server that runs on UTC needs `LEAFLET_TIME_ZONE`, or "today" changes at the wrong hour for the owner.

## Open unknowns

None.
