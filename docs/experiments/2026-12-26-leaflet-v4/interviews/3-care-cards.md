# Interview 3-care-cards

Session `bfc96434-b3ae-4eca-b72d-70f6d845cbe6`, 2026-12-25T23:49:12.711Z to 2026-12-26T00:16:05.802Z.

## Owner (played by Claude)

Issue 1 is being built now. Next we do the interview for issue 3: species care cards. The other two of issues 2 to 4 have their own interviews at the same time and are built side by side with this one, so keep out of their way: this issue owns the section About this species on the plant page; the daily tip (7) builds on what it stores. Same rules as before: one question at a time with your recommendation and why, only what would really change the spec, about 5 to 7 questions; settle the rest yourself. End with INTERVIEW DONE and the list of decisions you filled in. You will write the spec later, when issue 1 has merged and you can read the code. First question.

## Interviewer

**Question 1: Where do the care cards' texts come from?**

I recommend that the 20 starter species ship with finished cards: the building agent writes them, you review them in the pull request, and they arrive with a migration. For a species you added yourself, you write the card in the app, and you can edit any of the shipped cards the same way.

- **Why shipped texts:** the cards are there from the first day, cost nothing to run, work without the network, and are easy to test. The daily tip also gets reliable material to draw on.
- **Why not have Claude write them inside the app:** it would fill the gap for your own species nicely. But it needs an API key, a network connection, costs, and handling for slow or wrong answers. Your README already keeps Claude for a later issue, and "write a card for this species" would fit well there.
- **The catch:** an agent's plant advice can be wrong, and a test can't catch that. I'd have each card name a source, such as the Royal Horticultural Society, so you can check it. The agent would need web access while building to do that honestly.

So there are two things to settle: are shipped cards plus your own editing right, and do you want a source on each card?

## Owner (played by Claude)

Yes to both: ship cards for the 20 species, I can edit any card and write one for my own species, and each shipped card names its source with a link. No Claude in the app for now. The texts must be written fresh from the source, not copied.

## Interviewer

**Question 2: What is on a card, and how strictly is it structured?**

I recommend the four parts from your README, each a short text of its own, plus a list of problems:

- **Light, Water, Humidity:** one to three sentences each, up to 300 characters. For example: "Bright, indirect light. Direct midday sun burns the leaves."
- **Common problems:** up to five entries, each with what you see and what to do. For example: "Yellow lower leaves" and "Usually too much water. Let the top few centimetres dry out first."
- **Source:** a name and a link, optional on cards you write.

You can leave any part empty on your own card, and it simply isn't shown.

- **Why separate parts and not one long text:** every card reads the same way, so you find the answer quickly while standing at the plant. The daily tip can also pick one small, complete piece, such as a single problem, without cutting up a text.
- **Why no ratings, such as "light: 3 of 5":** they look precise but teach little. "Near an east window" tells you more.
- **The catch:** editing problems means adding and removing entries in the form, which is more to build than one text box.

Your README says the app should teach you, so there is one thing I would consider adding: a short "Good to know" part, for example where the plant comes from and why that explains its needs. It would also make the best daily tips. Do you want that fifth part, and are the other four right?

## Owner (played by Claude)

Yes, all four and the fifth part, Good to know. I like that it teaches why.

## Interviewer

**Question 3: How much of the card shows on the plant's page?**

A full card is long on a phone, probably more than one screen, and your history and notes (issue 5) come below it.

I recommend showing the whole card on the plant's page, but keeping it compact:

- **Always open:** Light, Water and Humidity, each with a small icon, then Good to know. These are the parts you'd glance at or read for pleasure.
- **Folded:** Common problems show only what you see, such as "Yellow lower leaves". Tapping one opens what to do. You scan for your symptom and read just that one.
- **At the bottom:** the source link in small muted text, and "Edit card".

- **Why not a short summary with a link to a separate card page:** the app should teach you, and what sits behind a link gets read less. It would also add a screen that nothing else leads to.
- **The catch:** you still scroll past the card to reach the history, on every visit. If you expect to open a plant mostly to check or write notes, folding the whole section to one line would suit you better.

When you open a plant, will you mostly want to read about it, or mostly get past the card to your notes?

## Owner (played by Claude)

Mostly to read and to do the care; your compact layout is right, with the problems folded.

## Interviewer

**Question 4: What does the section show when there is no card to show?**

This happens in two cases, and I recommend treating them differently:

- **The plant has a species, but it has no card** (one you added yourself): the section shows "No care card for Hoya yet." and a button "Write a care card". It opens the same form that edits a card, and any single filled part is enough to save it.
- **The plant has no species:** the section isn't there at all. There is nothing to write a card about, and a permanent reminder would nag you about a plant you simply can't identify.

- **Why the invitation in the first case:** without it, you would have no way to discover that you can write a card. Issue 1's rule against empty placeholders was about features that don't exist yet, so this doesn't break it.
- **One consequence:** a card belongs to the species, not to the plant. If you have three Hoyas, you write the card once and all three show it, and an edit from any of them changes it for all. The form would say so: "This card is shown on all your Hoya plants."

Is hiding the section right for a plant without a species, or would you like a hint there, such as "Choose a species to see its care card", that leads to the edit form?

## Owner (played by Claude)

Hide it without a species, no hint. The invitation for a species without a card is right.

## Interviewer

**Question 5: What happens to a shipped card once you edit it?**

There are two parts to this: the source, and getting the original back.

I recommend that an edited card is simply yours from then on:

- **The source stays**, because most of the text still comes from it, but its label changes from "Source: RHS" to "Based on: RHS, edited by you". The page then never claims that the source says something you wrote. You can also change or clear the source in the form.
- **No update ever overwrites it.** If a later version of leaflet corrects the shipped cards, it changes only those you haven't touched.
- **There is no "Restore original" button.** The app would have to keep both versions of every card for something you may never use. The original texts stay in the repo if you ever need one.

- **Why this matters now:** the app has to remember which cards you have edited from the very first edit. Added later, it couldn't tell your texts from the shipped ones.
- **The catch:** if you overwrite a good text by mistake, you can't get it back with a tap. The form's Cancel protects you only until you save.

Can you live without a restore button, and is the "edited by you" label what you want?

## Owner (played by Claude)

I can live without restore, and the label is right.

## Interviewer

**Question 6: Should a card say whether the plant is poisonous?**

This wasn't in your README, but several of the 20 starter species are harmful if chewed, among them Monstera, Golden pothos, Peace lily and Jade plant. Sources on house plants usually mention it.

I recommend a sixth part, **Safety**, with one or two plain sentences, for example: "Poisonous to cats and dogs if chewed. The sap can irritate skin." It would sit after Good to know, or be left out like any other empty part.

- **Why a part of its own:** hidden inside Good to know, it's easy to miss, and you'd look for it in a hurry. Because all 20 shipped cards would fill it, a missing warning would never be mistaken for "safe": a harmless plant says "Not known to be poisonous to cats, dogs or people."
- **Why now:** the agent will have the sources open while writing the 20 cards anyway. Adding it later means going through all of them again.
- **The catch:** a wrong statement here does more harm than a wrong one about light. I'd therefore require a source that covers poisoning specifically, such as the ASPCA's plant list, so some cards would name two sources.

Do pets or small children ever get near your plants, or is this a part you would never read?

## Owner (played by Claude)

No Safety part in version 1: a wrong line there does harm, and I would want to do it properly as its own issue. Five parts. If that was all, finish.

## Interviewer

INTERVIEW DONE

These are the decisions I filled in myself for issue 3. **The first five are the ones most worth checking.**

**Worth checking**
1. **Shipped cards say nothing about poison**, not even in passing. The spec will list safety as out of scope, so a card's silence never means a plant is safe.
2. **One source per card.** Everything on a shipped card, Good to know included, must be supported by that one page. The building agent opens each page while writing. If it can't open a page, it picks another source and never writes from memory.
3. **You review the 20 texts in the pull request.** Tests can check that cards are complete, but not that they are true.
4. **A card can't be deleted**, only changed. Saving needs at least one of the five parts filled in; a source alone isn't enough. The error is "Fill in at least one part."
5. **The card doesn't suggest a watering interval.** It describes how to water in words, and the number of days belongs to issue 2, so the two issues don't depend on each other.

**Content**

6. The order is Light, Water, Humidity, Good to know, Common problems, source.
7. Good to know has up to 500 characters. A problem has up to 80 for what you see and 300 for what to do, and needs both. Texts are plain, without formatting.
8. Shipped cards fill all five parts, with two to five problems each. They are in plain English with metric units.
9. Each part and each problem makes sense read alone, because the daily tip will show single pieces.

**Editing**

10. The form has its own page, `/plants/<id>/care-card`. Saving and Cancel both return to that plant.
11. Problems keep the order you enter them in. You can add and remove them, but not rearrange them.
12. A link must start with `http://` or `https://` and needs a source name. A name without a link is fine. Links open in a new tab.
13. Saving a shipped card without changing anything doesn't mark it as edited. Your own cards never say "edited by you"; they show "Source: …" if you gave one.
14. If you clear the source of a shipped card, the source line disappears.
15. The toast is "Care card saved."

**Data and working side by side**

16. Cards get their own tables, tied to the species and not the plant. The species table doesn't change. Removing a plant leaves the card in place.
17. Issue 3 touches the plant's page only through its own section file and one line. It leaves the navigation, the list and the plant form alone.
18. Issues 2, 3 and 4 will probably each add a migration, and those can clash when merged. Whichever merges later recreates its own migration on top of the others and never changes one already on `main`.

**Tests**

19. The two seams stay the same. The browser tests cover reading a card, unfolding a problem, editing, writing a first card, two plants sharing one card, and no section without a species.
20. The data tests check that all 20 shipped cards are complete and within the limits, that the migration keeps existing plants and species, and that an edited card is recognised as edited. No test opens the source links, since tests don't use the network.

I'll write the spec when you tell me issue 1 has merged, after reading its code. Until then, tell me if you want any of these changed.

## Owner (played by Claude)

Your list of decisions is accepted. Issue 1 is built and about to merge; its code is in /private/tmp/claude-501/s/035199713478/scratchpad/pr (read only: docs/design.md, app, components, lib, drizzle, e2e, tests). Read it, then write the spec for issue #3 to /Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/3-care-cards.md, and only that file. Same form and rules as the spec of issue 1 (/Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/1-plants.md): 10 to 16 stories that can be seen in the running app, exact texts, seams named, "## Open unknowns" with "None." Do not repeat the rules for the whole app; refer to docs/design.md and to .agents/specs/1-plants/spec.md. Name the neighbours: issues 2 and 4 are built at the same time by other agents, so say which files or parts this issue leaves alone, and that whoever merges later regenerates its own migration on top of main. Re-read it once against the interview, then say SPEC WRITTEN with what you are unsure of.

## Interviewer

SPEC WRITTEN: `/Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/3-care-cards.md`

It has 15 stories and passes Flywheel's spec check. I re-read it against the interview and your 20 accepted decisions, and only fixed how three placeholders display.

**What reading the code changed**
- **Migrations can be skipped silently.** Drizzle ignores any migration dated earlier than the last one applied. If a neighbour merges first, a renumbered file with its old date would never run on your database. The spec therefore asks for a later date too. This applies equally to issues 2 and 4, so their specs should say it as well.
- **The card can't be a description list.** Issue 1's browser tests expect the plant's details to be the only one on the page.
- **Tests need a wider reset.** Today it clears only plants and added species, so an edited shipped card would carry over into the next test. The spec asks for the shipped cards to be restored each time.

**What I'm unsure of**
1. **Run time:** Flywheel stops a run after 90 minutes. Reading 20 sources and writing 20 cards comes on top of the feature itself, and I don't know if that fits. You could raise the limit for this issue.
2. **Access to sources:** some sites, possibly including the RHS, may block automated reading. The builder must then use another trusted source, so expect a mix.
3. **One source per card:** a single page may not support all five parts, especially the "why" in Good to know. The builder may have to search longer for some species.

**Small things I decided while writing**
- A source name can have up to 60 characters and a link up to 500.
- Line breaks you type become spaces, as everywhere else in the app.
- Opening the card form of a plant without a species takes you to the plant's page.
- If the plant's species changes elsewhere while the form is open, the card is saved for the species the form named.
