# Interview 2-watering

Session `2369fbb5-4d33-4ec2-af57-8344966dce79`, 2026-12-25T23:49:12.711Z to 2026-12-26T00:16:50.047Z.

## Owner (played by Claude)

Issue 1 is being built now. Next we do the interview for issue 2: watering and due today. The other two of issues 2 to 4 have their own interviews at the same time and are built side by side with this one, so keep out of their way: this issue owns the Today screen, the navigation bar and the Care section on the plant page; fertilising (6) and history (5) come after it and build on how it stores care. Same rules as before: one question at a time with your recommendation and why, only what would really change the spec, about 5 to 7 questions; settle the rest yourself. End with INTERVIEW DONE and the list of decisions you filled in. You will write the spec later, when issue 1 has merged and you can read the code. First question.

## Interviewer

**Question 1: When you water a plant early or late, when is it due next?**

I recommend counting from the day you actually watered it. With an interval of 7 days, a plant due on Monday that you water on Wednesday is next due the following Wednesday.

- **Why:** the soil dries from the last watering, not from a calendar. With a fixed schedule, a plant watered two days late would come up again after only five days, and overwatering kills more house plants than forgetting does.
- **How it is stored:** every watering is kept as its own record with its day, and the due date is always worked out from the latest one, never saved. Issue 5 can then show the history from the first day you used the app, and issue 6 can record fertilising the same way.
- **The catch:** plants drift apart. Five plants that you water together today with different intervals will come due on different days, so there is no fixed "watering Sunday".

Does counting from the last watering suit you, or do you water on fixed days of the week and want the app to follow that?

## Owner (played by Claude)

Count from the day I actually watered. No fixed weekdays.

## Interviewer

**Question 2: Where does a plant's watering interval come from, and what happens to a plant that has none?**

I recommend that you set it yourself, as a whole number of days from 1 to 90, and that it is optional. A plant without one is never due and never appears on Today. Its Care section says "No watering schedule yet" with a "Set schedule" button.

- **Why optional:** the plants you enter with issue 1 will have no interval when this arrives. A made-up default such as 7 days would fill Today with wrong advice, and for a cactus or a ZZ plant it would be harmful.
- **Why not suggested from the species:** that knowledge belongs to the care cards in issue 3, which is being built at the same time. A later issue can offer "the card says about 10 days" once both exist.
- **Where you set it:** in the Care section on the plant's page, not in the add and edit form. That keeps this issue out of the form, and fertilising can later get its own setting in the same place.
- **The catch:** adding a plant and giving it a schedule are two steps. For your first 20 or 30 plants, that means opening each one once.

Is setting it on the plant's page fine, or do you want the interval in the add form as well, so that a new plant is ready in one go?

## Owner (played by Claude)

On the plant's page is fine: after adding I land there anyway. Optional, 1 to 90 days.

## Interviewer

**Question 3: When you set a schedule on a plant the app has never seen watered, when is it first due?**

I recommend that setting the schedule also asks "Last watered", as a date you can leave empty, with the same "Today" button as in the plant form.

- **If you fill it in**, it is saved as a real watering, and the next one is counted from it.
- **If you leave it empty**, the plant is due today. You check the soil, water it if needed, and mark it done. From then on the app knows.
- **Why not count from the day you set the schedule:** that quietly claims you watered it that day. A plant with a 14-day interval that was already dry would wait two more weeks.
- **The catch:** if you set up 20 plants in one evening and leave the date empty, all 20 are on Today at once. That happens only once, and filling in a rough date avoids it.

The question appears only while the plant has no watering recorded. Changing the interval later asks for nothing and simply recalculates from the last watering.

Does "due today when unknown" suit you?

## Owner (played by Claude)

Yes, due today when unknown, and ask for last watered when I set it.

## Interviewer

**Question 4: What should Today show?**

I recommend two groups, and only what you can act on now:

- **Overdue**, the longest overdue first, each with "3 days late".
- **Due today**, in alphabetical order.

Each row looks like a row in the Plants list, with the leaf, the name and the room under it, plus a "Watered" button at the end. Tapping the rest of the row opens the plant. I show the room and not the species because you walk around the home with this list.

When nothing is due, it says "Nothing to water today" and names what comes next: "Next: Monstera, in 2 days". If no plant has a schedule yet, it says so and links to Plants.

- **Why no list of upcoming plants:** Today should be something you can finish. Each plant's own page shows its next date.
- **Lateness and colour:** red is only for removing and errors, so being late gets the terracotta accent, always with the words beside it. That would be its first real use.
- **The alternative:** group by room instead, which suits a walk through the home better but hides what is most urgent.

Do you want urgency first, or rooms first? And would you miss a look ahead at the next few days?

## Owner (played by Claude)

Urgency first, room under the name, Next: ... when nothing is due. No look ahead. One tap on Watered must be easy to take back, with an Undo in the toast: I will hit the wrong row with wet hands.

## Interviewer

**Question 5: What if you watered a plant yesterday and forgot to mark it, or notice a wrong tap after the toast has gone?**

I recommend that the Today screen always records today, with one tap, and that the Care section on the plant's page handles the exceptions:

- **"Watered"** records today, as on the Today screen. It works even when the plant isn't due.
- **"Watered on another day"** asks for a date, today or earlier. The due date always follows the latest watering, so adding an older one never moves it back.
- **"Last watered"** shows the day, with a way to remove that entry after a confirmation. The due date then goes back to what it was before.

A plant has at most one watering per day, so a second tap on the same day adds nothing.

- **Why now and not in issue 5:** the due date is only as good as the last watering. Until history arrives, a wrong entry would otherwise be stuck.
- **Where it stops:** this issue only reaches the latest watering. The full list, with correcting older entries and adding notes, is issue 5.

Is that the right split, or is Undo in the toast enough for you until issue 5?

## Owner (played by Claude)

Good split, all of it. One watering per plant per day.

## Interviewer

**Question 6: What do you do when a plant is due but its soil is still wet?**

I recommend a second action, "Not yet", which moves this one due date to 2 days from today. It sits on the plant's page and in a small menu on the Today row, so that "Watered" stays the only big button. It has Undo in the toast, like "Watered".

- **Why:** the app only knows days, not soil, and in winter plants drink much less. Without this, you either leave the plant overdue, until you stop trusting the list, or tap "Watered" when you didn't, which spoils the history that issue 5 shows.
- **What it changes:** only the current due date. The interval stays, no watering is recorded, and the next watering clears it. You can use it again when the 2 days are up.
- **Why a fixed 2 days:** a picker makes you decide something with wet hands, and checking again in 2 days is reasonable for nearly any plant.
- **The catch:** it is one more thing to store and test, and issue 6 has to decide whether fertilising gets it too. Changing the interval by season stays a later issue.

Do you want "Not yet" in version 1, or should a plant with wet soil simply stay on the list as overdue until you water it?

## Owner (played by Claude)

Yes, I want Not yet, as you describe it. Fertilising should get it too later. If that was all, finish.

## Interviewer

INTERVIEW DONE

These are the decisions I filled in myself. **The first four are the ones most worth checking.**

**Worth checking**
1. **Storage is ready for fertilising.** Waterings, schedules and "Not yet" are stored with a kind of care, and watering is the only kind for now. This bends our rule of preparing nothing in advance. Issues 5 and 6 are built side by side on it, and this way neither has to reshape your data.
2. **A plant with no known watering stays "due today" every day** until you water it. It never becomes "3 days late", because the app can't know that.
3. **A plant without a schedule has no "Watered" button.** You set a schedule first. If you remove a schedule, the past waterings stay and the plant leaves Today.
4. **Today refreshes when you come back to it.** A page left open overnight on your phone would otherwise show yesterday's list.

**Due dates**

5. The due date is the later of two days: last watering plus interval, or the "Not yet" day. Once a "Not yet" day has passed, lateness counts from that day.
6. A watering on or after the day you tapped "Not yet" cancels it. Undoing that watering brings it back.
7. "Not yet" is offered only when a plant is due or overdue.
8. "Watered on another day" refuses future dates with the same message as the plant form. A day before the date acquired is allowed.

**Today screen**

9. A row disappears as soon as you tap "Watered" or "Not yet". Its toast names the plant and stays about 8 seconds, and Undo takes back only that tap.
10. If several plants come next on the same day, it reads "Next: Monstera and 2 more, in 2 days".
11. With no plants at all, Today invites you to add the first one.
12. Plants equally late are in alphabetical order.

**Navigation**

13. The bar is on every screen, forms included, with an icon and a word for each destination. There is no count on the Today tab. Toasts appear above the bar and never cover it.
14. `/` becomes Today, and the name "leaflet" in the header leads there. Issue 1's test that `/` sends you to `/plants` changes with it.

**Care section**

15. It shows the interval, the last watering, the next due day, and the actions. The schedule is set and changed in a small dialog on the plant's page.

**Keeping out of the other issues' way**

16. This issue adds one section to the plant's page and doesn't touch the plant form or the Plants list.
17. Today's rows reuse the leaf from the Plants list, so photos from issue 4 can appear in both places.
18. Issues 2 to 4 may each add a database migration. Whichever merges later recreates its own on top of the others, and never edits one that has already merged.

I'll write the spec once issue 1 has merged and I can read the code. Until then, tell me if any of these should change.

## Owner (played by Claude)

Your list of decisions is accepted. Issue 1 is built and about to merge; its code is in /private/tmp/claude-501/s/035199713478/scratchpad/pr (read only: docs/design.md, app, components, lib, drizzle, e2e, tests). Read it, then write the spec for issue #2 to /Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/2-watering.md, and only that file. Same form and rules as the spec of issue 1 (/Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/1-plants.md): 10 to 16 stories that can be seen in the running app, exact texts, seams named, "## Open unknowns" with "None." Do not repeat the rules for the whole app; refer to docs/design.md and to .agents/specs/1-plants/spec.md. Name the neighbours: issues 3 and 4 are built at the same time by other agents, so say which files or parts this issue leaves alone, and that whoever merges later regenerates its own migration on top of main. Re-read it once against the interview, then say SPEC WRITTEN with what you are unsure of.

## Interviewer

Checking the new spec against its neighbours 3 and 4 turned up three places that need changing. I'm fixing those now.

SPEC WRITTEN: `/Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/2-watering.md`

It has 16 stories and passes Flywheel's spec check. I re-read it against the interview and against the specs for issues 3 and 4, which are now in the same folder.

**Differs from the list you accepted**

1. **No photos on Today.** I had said photos could appear there too. The issue 4 spec says Today keeps the leaf and photos there are a later change, so this spec now says the same.
2. **Two tests from issue 1 change, not one.** The bar adds a second link called "Plants" to the plant's page, and one existing test expects only one.

**Added while writing, so please check**

3. **Double tap:** when a row leaves Today, the next one slides under your finger. The spec says a double tap must not water that plant too.
4. **Undo also covers "Watered on another day".** Until issue 5, only the latest watering can be removed, so a wrong older date would otherwise be stuck once saved.
5. **"Not yet" on a plant with no known watering:** it leaves Today for 2 days and then comes back as "due today", never as late.
6. **Removing a schedule asks first**, and says that past waterings are kept.
7. **Exact texts and menu names** are mine wherever we hadn't agreed on them. "Watered on another day", changing the schedule and both removals sit in a "Watering actions" menu, to keep the Care section calm.

**Less sure of**

8. **Several toasts at once:** if you tap "Watered" on several plants quickly, the toasts stack and only the newest Undo is easy to reach. The older ones still work, but on a phone they may be hard to get at within 8 seconds.
9. **A new day while the app stays open in front of you:** Today refreshes when you come back to it, not at midnight while you are looking at it. The browser tests can't change the date, so they prove the refresh with a second tab. The date rules are tested separately.
