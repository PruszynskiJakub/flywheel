# Interview 4-photos

Session `920dd201-35ba-4ce6-b8cf-c7c829ac9c44`, 2026-12-25T23:49:12.711Z to 2026-12-26T00:17:09.916Z.

## Owner (played by Claude)

Issue 1 is being built now. Next we do the interview for issue 4: plant photos. The other two of issues 2 to 4 have their own interviews at the same time and are built side by side with this one, so keep out of their way: this issue owns the photo on the plant page and in the list, and the photo files. Same rules as before: one question at a time with your recommendation and why, only what would really change the spec, about 5 to 7 questions; settle the rest yourself. End with INTERVIEW DONE and the list of decisions you filled in. You will write the spec later, when issue 1 has merged and you can read the code. First question.

## Interviewer

**Question 1: Does a plant have one photo, or several?**

I recommend exactly one: the plant's portrait. It sits at the top of the plant's page and, small and round, in the plant's row in the list. A new photo replaces the old one, whose file is then deleted.

- **Why one:** the README says "photo", singular, and its job is to help you recognise the plant. With one, there is no gallery, no choosing a cover picture and no deleting from a set.
- **The catch:** you can't look back at how a plant grew, because replacing a photo loses the old one for good.

If you want to see growth over time, I'd make that its own issue later, probably as dated photos in the history from issue 5. The portrait would stay as it is, so choosing one now doesn't block that.

Is one photo per plant enough for version 1, or is watching your plants grow part of why you want photos at all?

## Owner (played by Claude)

One photo per plant is enough. Watching it grow can be its own issue later.

## Interviewer

**Question 2: Where do you add, change and remove the photo?**

I recommend doing it only on the plant's page, in the photo section at the top, and not in the add and edit form.

- **Without a photo**, the section is a low strip with a leaf and an "Add photo" button, so the page doesn't start with a big empty box.
- **With a photo**, a small button on the picture opens a menu with "Change photo" and "Remove photo".
- **Choosing a picture saves it straight away.** There is no separate save button.

Why not in the form:

- After adding a plant you land on its page anyway, so the photo is one tap further.
- If a form with a photo has a mistake in another field, keeping the chosen picture is awkward, and you were promised that nothing you entered gets lost.
- Issue 2 will probably add the watering interval to that same form at the same time, so staying out of it avoids a conflict.

The catch is that entering all your plants takes two steps each: first the form, then the photo.

Is adding the photo on the plant's page right for you, or do you want it in the form while you walk around entering plants?

## Owner (played by Claude)

On the plant's page, saved at once. One tap more is fine.

## Interviewer

**Question 3: Which pictures must the app accept, and from which devices?**

I recommend JPEG, PNG and WebP up to 20 MB. On a phone, "Add photo" lets you take a new picture or choose one from your library.

- **What this depends on:** iPhones store photos as HEIC, a format most browsers can't show and the usual image tools for a server can't read. When you upload from an iPhone's library through the browser, the phone normally converts the picture to JPEG if the page asks for JPEG, so that path should work without extra effort.
- **The catch:** a `.heic` file on your computer, such as one sent by AirDrop to a Mac, would probably be refused, with a message saying which formats work.
- **The alternative** is to convert HEIC in the app. That adds a heavier dependency and slower uploads, for a case that may be rare for you.

Which phone do you use, and will you mostly add photos straight from it, or also from files on a computer?

## Owner (played by Claude)

Take an iPhone as given, and photos mostly straight from it. Your list of formats is fine; no HEIC conversion, a clear message is enough. Turned photos must stand upright, and I don't want the place where a photo was taken kept in the file.

## Interviewer

**Question 4: Should the app keep your original photo, or only a smaller copy?**

I recommend only smaller copies. When you add a photo, the server turns it upright, strips all hidden data including the place, and saves two files: a large one for the plant's page, up to 1600 px on its longer side, and a small square one for the list. The original is not kept.

- **Why:** an iPhone photo is often 2 to 5 MB, while the large copy should be a few hundred KB. Pages open quickly on mobile data, and your backup stays small. It also makes sure the place isn't left behind in a stored original.
- **Why 1600 px:** that is sharp across the full width of a phone and of the centred column on a computer.
- **The catch:** the app can't give you the full-size picture back. If a later feature needs more detail, such as diagnosing a problem with Claude from a photo, 1600 px should still show leaf spots reasonably well, but not every fine detail.

Your originals stay in the iPhone's library if you chose them from there. A picture taken directly through the browser may not be saved to the library, so the app's copy could be the only one.

Are smaller copies enough, or do you want the originals kept as well?

## Owner (played by Claude)

Smaller copies are enough.

## Interviewer

**Question 5: What shape is the photo on the plant's page, and what happens to the parts that don't fit?**

iPhone photos are usually upright, 3:4. Shown whole at the full width of a phone, one is about 500 px high, so it would push the name and later the watering button off the first screen.

I recommend a wide 4:3 frame at the top of the page, about 270 px high on your phone, filled by the middle of the picture. Tapping it opens the whole, uncropped photo on top of the page. The round photo in the list also uses the middle.

- **Why a fixed frame:** every plant's page looks alike, and the name and care stay in view, which is what you open the page for on most days.
- **Why no cropping tool:** it is a fair amount of work to build well for touch, and the middle suits most pictures of a single plant.
- **The catch:** a tall plant loses its top and its pot in the frame, and if the plant stands at the edge of the picture, the round photo may miss it. The fix is to take another photo.

Is the 4:3 frame with tap to see the whole picture right, or would you rather see the whole upright photo on the page at once and scroll past it?

## Owner (played by Claude)

4:3 with a tap for the whole picture is right.

## Interviewer

**Question 6: Should the app ask before a photo is lost?**

A photo is lost in two ways: you remove it, or you replace it with another. As the app keeps no original, neither can be undone.

I recommend asking only when you remove one:

- **Remove photo** opens a confirmation in the same style as removing a plant: "Remove the photo of Monstera?" and "This can't be undone."
- **Change photo** doesn't ask. You tap Change and then choose a picture, which is already two deliberate steps, and backing out of the picker changes nothing. The old photo is deleted only once the new one is safely saved, so a failed upload or a refused file never costs you the old one.

**The catch:** if you pick the wrong picture, it replaces the old one at once. You can choose again, but the old photo comes back only if you still have it on your phone.

The alternative is a preview with a "Use this photo" button before anything is saved. It is safer and shows you how the 4:3 frame cuts the picture, but it adds a tap every time and goes against "saved at once".

Is asking only on removal right for you?

## Owner (played by Claude)

Right, ask only on removal. If that was all, finish.

## Interviewer

INTERVIEW DONE

These are the decisions I filled in myself. **The first four are the ones most worth checking.**

**Worth checking**
1. **Photos need an address of their own.** The rule for the app is "no separate API", but a browser has to load the picture files from somewhere. I'd add one read-only address that serves only photos. Adding, changing and removing still use server actions.
2. **No login applies to photos too.** Anyone who can reach the app can see them.
3. **Migrations can collide.** If issues 2 and 3 also change the database, all three branches add a migration at the same time. Whichever merges later must generate its migration again on top of the others. The spec will say so.
4. **A backup must be the whole data folder** from now on, not only the database file.

**Files and data**

5. Photos live in their own folder inside the data folder. The database gets a small table of its own for photos, so the plant table isn't touched.
6. Every new photo gets a new file name, so a browser never shows you the old one after a change.
7. Both copies are saved as WebP. Small pictures aren't enlarged.
8. Removing a plant deletes its photo files too. If a file can't be deleted, the plant is still removed. If a file is missing, you see the leaf and not a broken picture.
9. The server checks what a file really is, not just its name. Animated pictures keep only their first frame.

**Screens**

10. While a photo uploads, the button shows that it is busy and can't be tapped again. There is no percentage.
11. Messages appear in the photo section, and the old photo stays:
    - Wrong format: "Use a JPEG, PNG or WebP photo."
    - Too big: "Use a photo of 20 MB or less."
    - Damaged: "This photo can't be read. Try another one."
12. The toasts are "Photo added.", "Photo changed." and "Photo removed."
13. The whole picture opens on a full-screen overlay with a close button. There is no zoom of our own.
14. The button on the picture has a solid background, so it stays readable on any photo.
15. Screen readers hear "Photo of Monstera" on the plant's page. In the list the photo is silent, because the name is right beside it.
16. In the list, the round photo takes exactly the leaf's place and size, so rows don't move. Plants without a photo keep the leaf.

**Staying out of the others' way**

17. This issue touches only the photo section, the start of a list row, the photo files, and the step that deletes them along with a plant. It leaves the form, the navigation and the other sections alone. If the Today list from issue 2 should show photos, that is a later change.

**Tests**

18. They use the same two seams as issue 1. Small test pictures are kept in the repo, including one that is turned and one that carries a place. The tests prove that the first stands upright, that the place is gone from the saved files, and that no files are left behind after changing or removing a photo or removing a plant.
19. A real iPhone can't be tested automatically. Please try both taking a photo and choosing one from the library once, before you merge.

I'll wait until issue 1 has merged, then read the code and write the spec.

## Owner (played by Claude)

Your list of decisions is accepted. Issue 1 is built and about to merge; its code is in /private/tmp/claude-501/s/035199713478/scratchpad/pr (read only: docs/design.md, app, components, lib, drizzle, e2e, tests). Read it, then write the spec for issue #4 to /Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/4-photos.md, and only that file. Same form and rules as the spec of issue 1 (/Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/1-plants.md): 10 to 16 stories that can be seen in the running app, exact texts, seams named, "## Open unknowns" with "None." Do not repeat the rules for the whole app; refer to docs/design.md and to .agents/specs/1-plants/spec.md. Name the neighbours: issues 2 and 3 are built at the same time by other agents, so say which files or parts this issue leaves alone, and that whoever merges later regenerates its own migration on top of main. Re-read it once against the interview, then say SPEC WRITTEN with what you are unsure of.

## Interviewer

SPEC WRITTEN: `/Users/jakubpruszynski/Projects/flywheel/docs/experiments/2026-12-26-leaflet-v4/specs/4-photos.md`

It has 16 stories and passes Flywheel's spec check. I re-read it against the interview and the code. The spec for issue 3 is already in the same folder: it leaves the list, the leaf and plant removal alone, and it has the same migration rule. I haven't seen a spec for issue 2, so that boundary is only described from this side.

**What I'm unsure of, or decided while reading the code:**

1. **Round photos and the leaf:** we agreed on a round photo in the leaf's place, but the leaf that was built sits on a square with rounded corners. I made the leaf's background round too, so mixed rows match. Making the photos rounded squares instead would leave the leaf as it is.
2. **iPhone behaviour:** I expect the iPhone to convert HEIC to JPEG and to offer both camera and library, but nothing here has tested that. If it doesn't, you get the message about formats. Please try both before you merge.
3. **Upload limit:** Next.js refuses uploads over 1 MB unless told otherwise, so most iPhone photos would have failed. The spec raises the limit and tests it with a photo of several MB. The raised limit applies to every form in the app, not only photos. A web server you put in front of leaflet needs its own limit raised too, and the README will say so.
4. **Missing file:** if either of a photo's two files is missing, the plant counts as having no photo. You then see the leaf and "Add photo", and adding one repairs it.
5. **Interrupted saves:** if the machine stops in the middle of saving, an unused file can stay in the folder. It does no harm, and I left cleaning it up out of scope.
6. **Shared test files:** issues 3 and 4 both add lines to `e2e/look.spec.ts` and `e2e/support/app.ts`, so expect small merge conflicts there. In each case both sides' lines stay.

The first is the only one that needs your taste. If you say nothing, the leaf becomes round.

## Owner (played by Claude)

Rounded squares: the photo in the list takes the leaf's shape and size exactly as built, and the leaf stays as it is. Change the spec for that. Make sure it also says, as the spec of issue 2 does, that Drizzle skips a migration with an older timestamp, so it must be generated again, not renumbered. Then DONE.

## Interviewer

DONE

Both changes are in the spec, and it still passes Flywheel's spec check with 16 stories:

- **List photo:** it takes the leaf's shape and size exactly as built, a square with rounded corners. The leaf itself doesn't change. The line about `docs/design.md` no longer mentions a round picture.
- **Migrations:** the spec now says that Drizzle silently skips a migration whose timestamp is older than the last one applied. Whoever merges later must therefore generate theirs again, not renumber it, and its timestamp must be later than all those on `main`.
