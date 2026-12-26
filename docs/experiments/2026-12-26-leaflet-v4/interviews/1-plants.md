# Interview 1-plants

Session `786d82c3-3dbb-4a52-8e08-e3f7697f2972`, 2026-12-25T23:42:37.372Z to 2026-12-25T23:46:58.636Z.

## Owner (played by Claude)

/pruszynski-skills:grill-me You interview me, the owner of leaflet, about version 1 of a new app and then about its first issue. Everything about it: /Users/jakubpruszynski/Projects/leaflet-v4 (README.md, AGENTS.md, .claude/skills/shadcn). Only read there, never write. It is a fresh start: do not look at the older leaflet repos, ask me instead. Version 1 will be 7 issues, each built by an autonomous agent (Flywheel) from a spec: 1 app shell with shadcn/ui, and plants (add, list, open, edit, remove); 2 watering and due today; 3 species care cards; 4 plant photos; 5 care history and notes; 6 fertilising; 7 daily tip. 2 to 4 are built side by side after 1, and 5 to 7 side by side after those. This interview: what matters across the whole app (stack, look, data, tests), then issue 1 in depth. One question at a time, each with your recommended answer and why, in a few plain sentences. Ask what would really change the spec, not what you can settle by reading or by a sensible default: about 8 to 12 questions. When you have what you need, say INTERVIEW DONE with a list of the decisions you filled in yourself, and wait. Do not write the spec yet. Start with your first question.

## Interviewer

I've read the README, AGENTS.md, the shadcn skill and the Flywheel config. AGENTS.md already settles pnpm, Vitest, Playwright, phone first, light and dark, committed migrations and plain dates, so I won't ask about those.

**Question 1: What should the app be built on, and where does the data live?**

I recommend Next.js (App Router, TypeScript), with one SQLite file in `data/`, accessed through Drizzle, which also generates the migrations.

- **Why Next.js:** pages and server code sit in one project with one command to run. Your `.gitignore` already lists `.next/` and `data/`, so you seem to be leaning this way.
- **Why SQLite:** you are the only user, so there is no database server to run. A backup is a copy of the folder, and each test run gets its own throwaway file.
- **The catch:** you want to host it later so it works from your phone. A SQLite file needs a host with a real disk, such as a small VPS, Fly.io or a computer at home. It doesn't work on Vercel, where you would need a hosted database such as Turso or Postgres.

Do you agree with Next.js and SQLite, or do you already know you want to host it on something like Vercel?

## Owner (played by Claude)

Agreed: Next.js with the App Router, TypeScript strict, one SQLite file through Drizzle, migrations applied by the app when it opens the database. I will host it myself on a small server with a real disk, never on Vercel. Server components and server actions, no separate API.

## Interviewer

**Question 2: What should the app look and feel like?**

I recommend shadcn's `nova` style on the Base UI base (the CLI's default), with a green primary colour on neutral, slightly warm greys. Light or dark follows the phone's setting, with no switch in the app.

- **Why a stock style with one accent:** all seven agents get the look from the theme's tokens, so screens built side by side still match. A custom design would need a design document first, and more could drift.
- **Why green only as an accent:** plant photos arrive in issue 4 and should be the most colourful thing on screen. Red stays reserved for removing things and for errors.
- **Why no theme switch:** following the system needs no settings screen, and you can add a switch later.

Are you happy with that, or do you have a preset code from ui.shadcn.com, or an app whose look you want to get close to?

## Owner (played by Claude)

Nova on Base UI is fine, and light/dark follows the system with no switch. But I want it calm, botanical and warm, not a grey admin panel with a green button: off-white paper background, deep green as primary, terracotta as a sparing accent, soft warm greys. All of it as theme tokens so every later screen gets it for free. Text must pass WCAG AA in both schemes. Red only for removing and errors, agreed.

## Interviewer

**Question 3: When you add a plant, how do you say what species it is?**

This matters most for the data, because care cards (issue 3) attach to a species and the daily tip will probably draw on them.

I recommend a separate species table from issue 1, with a common name and an optional Latin name. The plant form has a search box: pick an existing species, or type a new name and it is created on the spot. Issue 1 ships with about 20 common house plants already in the list, and issue 3 adds care cards to those same species.

- **Why not plain text on the plant:** "Monstera", "monstera" and "Monstera deliciosa" would become three species, and issue 3 would have to clean up your data before it could attach a card.
- **Why not a fixed list only:** sooner or later you will own something that isn't on it, and you shouldn't need a new release to add it.
- **The catch:** a species you type yourself has no care card until someone writes one. Issue 3 will have to decide what you see then.

Does that work for you? May a plant also have no species, for when you don't know what it is? I'd say yes.

## Owner (played by Claude)

Yes to all of it: a species table, pick or type a new one, about 20 common house plants to start with, and a plant may have no species. Two that differ only in capitals or spaces are the same species. When I search I may type the Latin or the common name. Keep the names in English; the app is in English.

## Interviewer

**Question 4: How should rooms work?**

I recommend that a room is just a name on the plant. The form suggests rooms you have already used, you can type a new one, and it is optional. As with species, capitals and extra spaces don't make a different room.

- **Why not a managed list of rooms:** that needs its own screens to add, rename and remove rooms. For one home with perhaps five to eight rooms, that is a lot of building for little use.
- **Why suggestions:** they keep the spelling consistent, so the plant list can be grouped by room now, and the due today list could be later.
- **The catch:** renaming a room means editing each plant in it. A room disappears by itself once no plant uses it.

This changes if you want a room to know things of its own, such as "north-facing, dark" or "humid", which care advice could use later. Is a plain name enough, or should rooms carry facts like that?

## Owner (played by Claude)

A plain name is enough for version 1. I may want light per room one day, but that is its own issue then. Group the plant list by room, plants without a room last.

## Interviewer

**Question 5: What should removing a plant do?**

Later issues hang care history, notes and photos on each plant, so this decides whether they survive.

I recommend that removing deletes the plant for good, along with everything attached to it, after a confirmation that names the plant: "Remove Monstera by the window? This can't be undone." Every later issue then follows one rule: what belongs to a plant goes with it, including photo files on disk.

- **Why delete:** it is simple and predictable. An archive has to be respected in every later list, count and tip, and six agents would each have to remember that.
- **The catch:** when a plant dies, its history is gone too, and for an app that teaches you, "what went wrong with my last calathea" could be worth keeping.

If you want that, the alternative is an "archived" state with a date: the plant leaves all lists but can still be opened. It costs a little more now and is much cheaper than adding it after issues 2 to 7.

Do you want to delete for good, or keep plants that died or were given away?

## Owner (played by Claude)

Delete for good, with the confirmation that names the plant. Keep it simple. The rule for later issues is good: what belongs to a plant goes with it, photo files too.

## Interviewer

**Question 6: What do you see when you open the app, and how do you move around?**

I recommend two destinations in a bar at the bottom of the phone screen, **Today** and **Plants**. On a wide screen the same two move to the top.

- **Today** becomes the home screen once issue 2 lands: what is due now, with the daily tip from issue 7 above it. That is the reason you open the app most days.
- **Plants** is the list grouped by room, with the add button.
- **Care cards** have no tab. You reach them from a plant, through its species.

In issue 1 there is nothing to show under Today, so I would ship only Plants, opening straight onto the list and without a bar for a single item. Issue 2 then adds the bar and the Today tab, and makes Today the home screen. Only issue 2 touches navigation, so it won't clash with 3 and 4, which are built at the same time.

The alternative is a single home screen with due plants on top and all plants below, with no navigation at all. That is simpler, but it gets long as your collection grows.

Do you want Today and Plants as two tabs, and is it fine that issue 1 has no bar yet?

## Owner (played by Claude)

Yes, Today and Plants, and no bar until issue 2. But let issue 1 put the plant list on /plants already, with / sending me there, so that issue 2 only has to take over / and no address changes. The shell itself (header with the name leaflet, the content width, light and dark, a place for messages) belongs to issue 1.

## Interviewer

**Question 7: How should the plant's own page be laid out, so that six later issues can each add to it?**

Watering, care card, photo, history and fertilising all land on this page, and some are built at the same time. Without a plan, they will compete for the same spot and conflict when merged.

I recommend one scrolling page, with an order fixed now and written into the repo in issue 1:

1. Photo (issue 4)
2. Name, species, room, date acquired and an actions menu (issue 1)
3. Care: watering (2), then fertilising (6)
4. About this species: the care card (3)
5. History and notes (5)

Each section is its own component in its own file, and the page only lists them in order. An agent adds one file and one line. Issue 1 ships only its own part, with no empty placeholders or "coming soon".

- **Why this order:** what you need to do comes before what you want to read, and history grows longest, so it goes last.
- **Why not tabs:** on a phone they hide things, and version 1 has too little content per section to need them.

Does that order match how you'd use the page, or would you put something else first, such as the care card above watering?

## Owner (played by Claude)

The order matches how I would use it. Write it down in a short docs/design.md that issue 1 creates: the look, the page order, and how a section is added. AGENTS.md is protected, agents cannot edit it, so don't plan on changing it.

## Interviewer

**Question 8: What does the add and edit form require, and what does it refuse?**

I recommend one form, on its own page, used for both adding and editing:

- **Name:** the only required field, up to 60 characters, spaces at the ends trimmed. Two plants may share a name; the list shows species under each name to help tell them apart.
- **Species and room:** optional, as agreed.
- **Date acquired:** optional and empty at first. A future date is refused with a message at the field. Past dates have no limit.
- **After adding**, you land on the new plant's page. **After editing**, you return to the plant's page. Both show a short message.

The choice that matters most is the date. Prefilling today is quicker for a plant you just bought. But you will probably start by entering all the plants you already own, and a prefilled date would quietly record a wrong one for each. So I'd leave it empty, with a "Today" button beside the field.

Is a name always needed, or would you rather leave it out and have the plant called by its species, such as "Monstera"?

## Owner (played by Claude)

Name is always needed. All as you say, with the empty date and the Today button. Species and room up to 60 characters as well. When something is wrong, the message is next to its field and nothing I typed is lost. If I leave the form half filled, no warning needed.

## Interviewer

**Question 9: What should the plant list show, and in what order?**

I recommend compact rows under a heading for each room:

- **Each row** shows the name, with the species underneath in muted text. The whole row opens the plant.
- **Order:** rooms alphabetically, "No room" last as you said, and plants alphabetically within a room. Names sort naturally, so "Fern 2" comes before "Fern 10".
- **Date acquired** appears only on the plant's page. In a list it is noise.
- **Empty state:** when there are no plants, a short friendly text and an "Add your first plant" button.
- **No search or filter in version 1**, as grouping by room is enough for one home.

The real choice is rows or a grid of picture cards. A grid looks lovely once photos exist, but until issue 4 it would be empty boxes, and on a 390 px screen it fits only four to six plants at once. Rows fit about ten, and issue 4 can put a small round photo at the start of each.

Are rows right, and roughly how many plants do you have? With more than about 40, I'd reconsider search.

## Owner (played by Claude)

Rows, yes. Plan for fewer than 40 plants, so no search. But once you leave out photos, let each row have a small leaf placeholder at the start from issue 1, so the list doesn't look bare and photos later take that place.

## Interviewer

**Question 10: How should the work be tested, by issue 1 and every issue after it?**

First, one thing I settled by reading Flywheel: your config leaves CI on, but the repo has none, so Flywheel would stop on the first pull request with "no CI showed up". Issue 1 therefore adds a GitHub Actions workflow that runs `pnpm check` and `pnpm test:e2e` on every pull request.

For the tests, I recommend two places to test, and no more:

- **Playwright, through the real app:** each user story gets at least one test that does what you would do, on a real server with a throwaway database, at 390 px wide. Each screen is also checked automatically for contrast (WCAG AA) in light and dark, and for sideways scrolling.
- **Vitest, for rules and data:** name clean-up, matching species and rooms, sorting and date rules, plus the data functions against a real temporary SQLite file. From issue 2 on, each new migration is also run on a database that already has plants in it.

Nothing is mocked, and there are no tests of single components and no screenshot comparisons. Those break whenever the look is adjusted, without telling you that anything is wrong.

The catch is that browser tests are slower, so I'd run them on phone size only, plus one check that the wide layout holds together.

Is that the right amount, or do you want screenshots attached to pull requests too, so you can judge the look without starting the app?

## Owner (played by Claude)

The right amount. Flywheel already attaches its proof screenshots to the pull request, so nothing extra for that. One wish: several agents run at the same time on this machine, so a test run must only use the port it is given and its own database, and never my data/ folder. And no test may need the network. If that was your last question, finish; I also want each user story to be something I can see or do, not a technical chore dressed up as a story.

## Interviewer

INTERVIEW DONE

These are the decisions I filled in myself. **The first four are the ones most worth checking.**

**Worth checking**
1. **No login in version 1.** Anyone who can reach the server's address can use the app, so put it behind a VPN or a proxy password when you host it. Hosting itself stays a later issue.
2. **No screen for managing species.** A species you type in gets only that one name. You can't correct it, add a Latin name or delete it in issue 1. After a typo, you pick or type the right one on the plant, and the misspelt one stays in the list.
3. **"Today" follows one time zone for the whole app**, set on the server and defaulting to the machine's own. A server running on UTC must be set to yours, or the day changes at the wrong hour.
4. **Backups are up to you.** The app has no export or backup feature.

**Species and rooms**

5. Typing a Latin name that is already in the list picks that species and doesn't create a second one.
6. When spellings differ only in capitals or spaces, the first one saved is kept.
7. The 20 starter species come with a migration, with common and Latin names. There are no sample plants, so the app starts empty.

**Data and server**

8. The database is in `data/` by default, and a setting can point it elsewhere. Tests always use that setting and refuse to run against `data/`.
9. The database itself enforces that what belongs to a plant is deleted with it. Removing a plant leaves its species in place.
10. The server checks every form, whatever the browser has already checked.
11. Issue 1 creates only the plant and species tables. Each later issue adds its own, with no columns prepared in advance.

**Screens**

12. The addresses are `/plants`, `/plants/new`, `/plants/<id>` and `/plants/<id>/edit`. An unknown plant shows a friendly "not found" page with a link back to the list.
13. Edit and Remove are in the actions menu on the plant's page, not in the list. After removing, you land on the list with a short message.
14. Empty fields are left out on the plant's page, not shown as "none".
15. On a wide screen, the content stays in one centred, readable column.
16. Icons are Lucide. The font ships with the app, so neither building nor testing needs the network for it.

**Tests and process**

17. Each test run uses only its `FLYWHEEL_PORT_BASE` range and its own temporary database, which it deletes afterwards. Installing packages and Chromium still needs the network, but the tests don't.
18. The GitHub Actions workflow is an implementation decision in the spec, not a user story. The same goes for the project setup, the theme and `docs/design.md`.
19. The stories for issue 1 are things you can see or do: add a plant, see plants by room, open one, edit one, remove one, pick or add a species, reuse a room, see what is wrong in a form, and use it all comfortably on a phone in light and dark.

I haven't written any of the spec. Tell me what to change, or say go and I'll write the spec for issue 1.

## Owner (played by Claude)

All 19 are fine. For 2: a misspelt species that stays is acceptable for now. Go: write the spec for issue #1 to /Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/1-plants.md, and only that file. Follow the to-spec template (/Users/jakubpruszynski/Projects/skills/skills/engineering/to-spec/SKILL.md; do not publish, I do that), with one more section at the end, "## Open unknowns", with the single word "None." in it. User Stories: a list numbered from 1, each "As the owner, I want ..., so that ...", 12 to 18 of them, each something I can see or do and that can be proven in the running app. Testing Decisions must name the seams with that word. State settled decisions plainly, include the exact texts of messages, and put the rules for the whole app under their own heading inside Implementation Decisions, since later specs refer to them. No file paths except those AGENTS.md or we have agreed on. When it is written, re-read it once against the interview and fix what does not match, then say SPEC WRITTEN with anything you are unsure of.

## Interviewer

SPEC WRITTEN: `/Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/1-plants.md`

It has 18 stories and passes Flywheel's own spec check. Re-reading it against the interview, I fixed two wordings: `<name>` in the removal title would have vanished on GitHub, and one line read as if your own plant names had to be in English.

**We didn't settle these in the interview, so please check them:**

1. **Half-typed species:** whatever is in the species field when you save counts. If you type "Monst" and save without picking, you get a new species "Monst", and it stays in the list. The stricter option is to make you pick a suggestion or tap `Add "Monst"`.
2. **Spaces in species and room names:** I took "differ only in capitals or spaces" literally, so "Snakeplant" and "Snake plant" are the same.
3. **Date field:** it is a text field with the "Today" button and no calendar. A browser's own date picker shows dates in the device's format, which breaks your `YYYY-MM-DD` rule.
4. **Test port:** tests use the second port of the range Flywheel hands out, so they can run while the app is open on the first. With no range set, that means 3001.
5. **Settings:** I named them `LEAFLET_DATA_DIR` and `LEAFLET_TIME_ZONE`. The first moves the whole data folder, not just the database, so the photos from issue 4 will sit beside it.
6. **`pnpm start`:** it builds the app each time before serving it. That is slower to start, but it never serves an old build.
7. **Terracotta:** it gets its own theme token, because shadcn's `accent` token also colours hovered rows and menu items. The spec doesn't say where issue 1 uses it, so the builder may not use it on any screen yet.
8. **Starter species and message texts:** the 20 species and the message texts I hadn't shown you are my picks. Botanists have renamed some of these plants, so I used the Latin names I believe are most common in shops, from memory.

The first is the one most likely to bother you in daily use.

## Owner (played by Claude)

All fine except 1: half-typed text must not become a species. What I typed counts when it matches an existing species by the comparison rule; otherwise I must pick a suggestion or tap Add "...", and saving without that shows an error at the field: 'Pick a species from the list, or add this one.' Change the spec file for that everywhere it matters (decisions, messages, tests), then say DONE.

## Interviewer

DONE

Half-typed text no longer becomes a species. The change is in these parts of the spec, and it still passes Flywheel's spec check with 18 stories:

- **Decisions:** typed text counts only when it matches an existing species. Otherwise you pick a suggestion or tap `Add "<typed text>"`. Saving without either shows the error, saves nothing and keeps your text.
- **Messages:** "Pick a species from the list, or add this one." is in the error table.
- **Tests:** the browser tests cover picking, typing a match, adding a species, and saving "Monst". The data tests check that unmatched text is refused and creates no species.
- **Wording:** story 4 and the Solution now say "add" a species, not "type" one.

I also settled three small cases the new rule raised:

- Changing the text after tapping Add undoes the Add, so you have to tap it again.
- An empty species field still means the plant has no species.
- If the text is over 60 characters, you see only the length message.
