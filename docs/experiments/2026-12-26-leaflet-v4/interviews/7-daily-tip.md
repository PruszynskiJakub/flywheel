# Interview 7-daily-tip

Session `d8980c9c-1f0f-49ee-bbde-d6414bf182b3`, 2026-12-26T00:25:32.646Z to 2026-12-26T01:44:39.957Z.

## Owner (played by Claude)

That spec is published and being built. You now do the interview for another issue: 7, the daily tip, from the care cards. Issues 5, 6 and 7 are built side by side after 2 to 4 have merged, each with its own interview at the same time as this one; the specs of 2 to 4 are in ~/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs. This issue owns the tip on the Today screen. Same rules: one question at a time with your recommendation and why, only what would really change the spec, about 4 to 6 questions; settle the rest yourself. End with INTERVIEW DONE and the list of decisions you filled in. You write the spec later. First question.

## Interviewer

I've read the specs of 2 to 4. In Question 6 of the first interview I put the tip above the due plants, but the Today screen has filled up since then, so I'll come back to its place.

**Question 1: Which species do the tips come from?**

I recommend only the species of plants you own. If you have a Monstera and a Snake plant, every tip is about one of those two, and it leads to that plant.

- **Why only yours:** the tip is useful the moment you read it, because the plant is standing in your home. A tip about an orchid you don't have is trivia, and you'd soon stop reading.
- **How long it lasts:** a shipped card has six to nine pieces (light, water, humidity, good to know and each problem). Ten species give you about 60 to 90 tips, so two to three months before one comes back.
- **The catch:** with only one or two species, tips repeat within a week or two. And if none of your plants has a species with a card, there is no tip at all.

The alternative is to fill the gap with the other shipped species, so you'd also get to know plants you might buy. That means more variety, but less use.

Do you want tips only about your own plants, or also about other species when you have few?

## Owner (played by Claude)

Only about species I own. When there is nothing to tell, there is no tip.

## Interviewer

**Question 2: How does the tip change from day to day, and can you ask for another?**

I recommend one tip a day with no "another tip" button. It stays the same all day, and leaflet remembers which tips you have already seen.

- **How it picks:** it shows a tip you haven't seen yet. Once you have seen them all, it starts again with the one you saw longest ago. It also avoids the same species two days in a row when you have more than one.
- **Why remember, and not just count days:** a tip worked out from the date alone would pass by on days you don't open the app, and adding or removing a plant would reshuffle everything. This way you miss nothing, and a repeat comes only when there is nothing new.
- **Why no button:** one small thing a day is easy to take in. With a button, you could tap through all your tips in one evening and then see only repeats.
- **The catch:** the app has to store which tip was shown on which day, so this issue gets a small table of its own. And on a day when the tip doesn't interest you, that's it until tomorrow.

Is one a day, with no way to ask for more, what you want?

## Owner (played by Claude)

One a day, no button. The tip should link to its plant.

## Interviewer

**Question 3: Where on Today does the tip go?**

In the first interview we said above the due plants. Now that issue 2's screen is worked out, I'd change that and put the tip **below** the lists.

- **Why below:** story 1 of issue 2 says you open leaflet to see at once what needs water. A tip of up to 500 characters on top could push the first plant halfway down a phone screen, every day, even after you have read it.
- **When it stands out:** on a day with nothing due, the screen has only "Nothing to water today" and the tip under it. That is most days, and also when you have time to read.
- **The catch:** on a day with many due plants, you have to scroll to find the tip. As you water them the rows disappear and it moves up, so it becomes a small reward at the end.

The alternative is to keep it on top but cut it to two lines that unfold when tapped. You'd always see it, but the reading would take a tap, and the watering list would still start lower.

Is below right, or do you want the tip to be the first thing you see?

## Owner (played by Claude)

Below is right.

## Interviewer

**Question 4: What does a tip look like, and where does it lead when you have several plants of one species?**

I recommend a quiet card with the heading "Tip of the day", which always shows one whole piece of a care card, word for word:

> **Tip of the day**
> **Monstera · Water**
> Water when the top few centimetres of soil feel dry. Roots that stay wet begin to rot.
> *Monty →*

A common problem reads the same way, with what you see in the second line: "Monstera · Yellow lower leaves", then what to do. All five parts of the card can become tips.

- **Why word for word:** nothing is shortened or reworded, so the tip can't say something the card doesn't. Issue 3 already asks for pieces that make sense alone.
- **The link** carries the plant's name and opens its page, where the full card is.
- **With several plants of the species**, I'd link the first by name, plus the count: "Monty and 2 more". The text is the same for all of them, and three links under one tip would be clutter.

The alternative is to list every plant of that species as its own link, which helps if you'd want to walk over and check each one.

Is one link enough, and do you want problems among the tips, or only the four parts about care and background?

## Owner (played by Claude)

One link with the count is enough. Problems are welcome among the tips. If that was all, finish.

## Interviewer

INTERVIEW DONE

These are the decisions I filled in myself for issue 7. **The first four are the ones most worth checking.**

**Worth checking**
1. **Your own words can become tips too.** Cards you wrote or edited count the same as shipped ones. The other choice would be shipped texts only, but then a species you added yourself would never get a tip.
2. **A tip counts as seen once you open Today that day**, even if you don't scroll down to it. Opening other screens doesn't count.
3. **A new tip matters more than a different species.** If only one species still has unseen tips, you get that species several days in a row before anything repeats.
4. **The pick is random** among the tips that qualify, so you don't read ten light tips in a row.

**The tip during the day**

5. If you edit its text, the tip shows the new text.
6. If its text is cleared, or you no longer have a plant of that species, another tip takes its place for the rest of the day.
7. If there was nothing to tell and you then add a plant with a card, the tip appears the next time you open Today.
8. The day changes in the app's time zone, as everywhere. Two open tabs or devices show the same tip.

**What counts as the same tip**

9. A part you edit stays the same tip and doesn't count as new. A problem is recognised by its "What you see" text, so changing that makes it a new tip.
10. What you have seen is remembered per species, even after its last plant is gone. If you get another one, you continue where you stopped.

**On the screen**

11. The tip also shows below "Nothing to water today" and "No watering schedules yet". With no plants, there is none.
12. When there is no tip, nothing takes its place: no heading and no hint.
13. The link names the alphabetically first plant of the species, then "and 1 more" or "and 2 more".
14. The tip shows no source and no "edited by you". Both are on the card, one tap away.
15. It uses neutral theme colours, because terracotta now means a late plant. You can't dismiss it, and there is no list of past tips.

**Data, neighbours and tests**

16. One new table records which tip was shown on which day, with at most one per day. The care card tables don't change.
17. The tip is a component of its own, with one line on the Today screen. Issue 6 will probably change the due lists there, so this issue leaves them alone, along with the plant's page and the care cards.
18. Migrations follow the same rule as before: whoever merges later regenerates its own on top of `main`, with a later date.
19. The two seams stay the same. How tips follow one another over many days is tested in the rules, with `today` and the random pick passed in. The browser tests cover one day: the tip, its link, the same tip after a reload, and no tip when there is nothing to tell.

I'll write the spec when 2 to 4 have merged and I can read their code. Until then, tell me if you want any of these changed.

## Owner (played by Claude)

All your decisions are accepted. Issues 3 and 4 are on main (/private/tmp/claude-501/s/035199713478/scratchpad/code-main) and issue 2 is about to merge (/private/tmp/claude-501/s/035199713478/scratchpad/code-watering has it, together with 3). Read what you need there, read only, and write the spec for issue #7 to /Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/7-daily-tip.md, and only that file. Same form and rules as the earlier specs in that folder: 8 to 14 stories that can be seen in the running app, exact texts, seams named, "## Open unknowns" with "None.", rules for the whole app referred to and not repeated. Issues 5 and 6 are built at the same time by other agents; their specs are being written beside yours, so agree the borders with them: which files each leaves alone, and the rule for migrations with the timestamp.
One thing we learned: GitHub's CI machine has 2 processors, and all three earlier pull requests failed there first, only because browser tests ran out of time: tests that did a lot in one go (20 species, eight plants, a 20 MB file) and tests that depend on how fast two taps follow each other. Say in Testing Decisions: keep each browser test small, set up data directly instead of through the forms where the form is not what is tested, and depend on no timing.
Re-read it once against the interview, then say SPEC WRITTEN with what you are unsure of.

## Interviewer

SPEC WRITTEN: `/Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/7-daily-tip.md`

It has 14 stories and passes Flywheel's spec check. I re-read it against the interview and your 19 accepted decisions; the one deliberate difference is point 1 below.

**What reading the code added**
- **Empty Today:** the "Nothing to water today" message fills the free height of the screen, so the tip would land at the very bottom. The spec asks for it directly below the message, which may mean a small change to the message's spacing.
- **Double taps:** when the last plant leaves the list, the tip moves up under your finger. The existing guard has to stop the second tap from opening its link.
- **Loading in advance:** the bar links to Today from every screen, and browsers can load such links early. The spec says this must not use up a tip, and a test checks it.

**What I'm unsure of**
1. **Repeats:** once you've seen everything, the tip shown longest ago wins, even if it's the same species as yesterday. In the interview I said the app would also avoid that. But with one full card and one tiny one, avoiding it would bring the tiny card's tip back every second day.
2. **A tip replaced during the day** no longer counts as shown. If you remove a plant and later get the same species again, you may see that tip a second time.
3. **Borders with 5 and 6:** I couldn't agree these with their authors, because neither spec was in the folder yet. I wrote mine from this side only: issue 6 owns the due lists and messages in `app/page.tsx`, and this issue adds one line at the end plus the spacing. **Please check that the spec for 6 says the same.**
4. **Code I haven't seen together:** issues 2 and 4 were in separate copies, so I haven't read them merged. I don't expect it to change this spec.

Your CI lesson has its own part in Testing Decisions, "Rules for the browser tests". I also added that nobody may raise the time limits just to make a test pass.
