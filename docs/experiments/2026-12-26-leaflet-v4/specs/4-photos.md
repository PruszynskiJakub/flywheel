# Plant photos

## Problem Statement

My plants are rows of names. Every row in the list starts with the same leaf, and a plant's page is only text. When I have two ferns, or a plant whose name I gave years ago, I have to read and remember to know which one I am looking at. The photos I take of my plants are on my iPhone, where leaflet cannot use them.

## Solution

Every plant can have one photo: its portrait. I add it on the plant's page, straight from my phone, and it is saved at once. It fills a wide frame at the top of the page, and a tap shows the whole picture. In the list it takes the place of the leaf. I can change it or remove it. leaflet turns the photo upright, makes it small enough to open quickly, and does not keep where it was taken.

## User Stories

1. As the owner, I want an "Add photo" button at the top of the page of a plant without a photo, so that I can give it one right where I look at it.
2. As the owner, I want a photo I choose to be saved at once, with a sign that it is being saved and a short message when it is done, so that I need no further step and know that it worked.
3. As the owner, I want the photo in a wide frame of the same shape on every plant's page, so that I recognise the plant and still see its name without scrolling.
4. As the owner, I want to tap the photo to see the whole picture and close it again, so that I can also look at the parts the frame cuts off.
5. As the owner, I want photos taken with the phone held in any direction to stand upright everywhere in the app, so that I never look at a plant lying on its side.
6. As the owner, I want photos as large as my iPhone makes them to be accepted, so that I do not have to shrink them first.
7. As the owner, I want to see a plant's photo at the start of its row in the list, and the leaf when it has none, so that I find a plant by how it looks.
8. As the owner, I want to change a plant's photo and see the new one everywhere at once, so that the portrait stays right as the plant changes.
9. As the owner, I want to remove a photo after a question that names the plant, so that a picture I do not want is gone for good.
10. As the owner, I want to back out of removing or changing a photo and find it unchanged, so that one wrong tap costs me nothing.
11. As the owner, I want a clear message when a file cannot be used, with the photo I had still there, so that I know what to choose instead and lose nothing.
12. As the owner, I want a photo that I save from the app to say nothing about where it was taken, so that a picture never gives away where I live.
13. As the owner, I want a plant's photo to be gone when I remove the plant, so that nothing of it stays behind.
14. As the owner, I want the photos to still be there after the app has been stopped and started again, so that I can trust it with them.
15. As the owner, I want the leaf instead of a broken picture when a photo's file is missing, so that the app stays usable and I can add the photo again.
16. As the owner, I want the photo, its menu and the whole picture to be readable and easy to use on my phone and on a wide screen, in light and in dark and on any photo, so that I can use them anywhere.

## Implementation Decisions

The rules for the whole app are in `.agents/specs/1-plants/spec.md` under "Rules for the whole app", and the look and the way a section is added are in `docs/design.md`. They hold here and are not repeated. This spec adds one exception: the read-only address for photo files, below.

### The neighbours

Issue 2 (watering and due today) and issue 3 (species care cards) are built at the same time by other agents, from the same `main`. This issue owns the photo on the plant's page, the start of a row in the plant list, and the photo files.

**It leaves alone:**

- the form for adding and editing a plant, its pages, and the actions and data functions that add, edit and check plants;
- `/`, the Today screen, the navigation bar and the shell in the root layout;
- everything about species;
- the plant's own section with the name and "Plant actions", and the care and species sections;
- the theme's tokens. No new ones are needed.

**It shares, and touches as little as possible:**

| Part | What this issue does there |
| --- | --- |
| `app/plants/[id]/page.tsx` | one line for the photo section, first in the order, and its import |
| the plant list | only the start of the row, and handing the photos to it |
| `lib/plants.ts` and `app/plants/actions.ts` | only what removes a plant |
| `lib/db/schema.ts` | adds one table and changes no other |
| `next.config.ts` | only the size limit for uploads |
| `e2e/look.spec.ts`, `e2e/support/app.ts` | adds its screens, and empties the photos between tests |
| `docs/design.md`, `README.md` | a few lines about photos |

- The plant type and the functions that read plants stay as they are. Photos have data functions and server actions in files of their own, and the photo section looks up the photo of the plant it is given. For the list, all photos are read with one query.
- If issue 2 shows plants on Today, they keep the leaf there. Photos on that screen are a later change.
- **Migrations:** all three issues may add one, and they will then have the same number. Whoever merges later regenerates their own migration on top of `main`: take the `drizzle/` folder from `main`, keep both sides' changes in `lib/db/schema.ts`, and run `pnpm db:generate` again. It must be generated again, not renumbered or merged by hand: Drizzle silently skips a migration whose timestamp in its journal is older than that of the last one applied, so a renumbered one would never reach a database that already has the others. The new one must have a later timestamp than all those on `main`.
- When another issue has already added the same shadcn/ui component, the one on `main` stays. A conflict in the lockfile is solved by running `pnpm install` again.

### Data and files

- A plant has no photo or one. A new table holds one row for each plant with a photo: the plant, and the photo's name. The plant is unique in it, and the row goes with its plant by the foreign key.
- The files are in the folder `photos` inside the data folder. It is created when it is needed.
- Two copies are saved for each photo, both as WebP. The original is never written to the data folder.
  - The **large** copy is the whole picture, up to 1600 px on its longer side.
  - The **small** copy is a square of up to 160 px, cut from the middle of the picture.
  - A picture smaller than that is not enlarged.
- Before that, the picture is turned upright as its file says. No hidden data goes into the copies: no place, no time, no camera, no embedded preview. The colours look as they did in the original.
- The name is random and new for every photo, also when a photo is changed. A file never changes under its name.
- Pictures are processed with `sharp`. It becomes a dependency of the app itself; today it is only there through Next.js.
- **Adding or changing:** the new files are written first, then the row is saved, then the old files are deleted. When something fails before the row is saved, the old photo stays as it was and the new files are deleted. When two changes happen at once, the last one stays and the files of the other are deleted.
- **Removing a photo:** the row is deleted first, then the files.
- **Removing a plant:** the plant is removed as today, then the files of its photo are deleted.
- A file that cannot be deleted is no reason to fail: the photo or the plant is removed all the same.
- When a plant has a photo but one of its files is missing, it is shown as a plant without a photo, on its page and in the list. Adding a photo then works as usual.

### The address of a photo

- The browser loads the files from `/photos/<file>`. This address is read-only. Adding, changing and removing are server actions, as everywhere.
- It serves only files that belong to a photo in the database. Everything else is "not found", above all any other path in the data folder.
- As a file never changes under its name, browsers may keep it. Shared caches may not.
- The saved copies are shown as they are. Next.js does not make further sizes of them.

### What is accepted

- JPEG, PNG and WebP, up to 20 MB, which is 20 × 1024 × 1024 bytes. What a file is, is decided by its content on the server, not by its name.
- Next.js refuses uploads to server actions over 1 MB unless told otherwise. The limit is raised so that a photo of exactly 20 MB gets through.
- The browser is told the three formats. An iPhone then normally turns its HEIC photos into JPEG by itself, and offers to take a photo or to choose one from the library. The app must not force the camera. There is no conversion of HEIC in the app.
- The browser checks the size before it sends anything, so a file that is too big is refused at once. The server checks it again.
- Of an animated picture, the first frame is used.

| When | Message |
| --- | --- |
| The file is larger than 20 MB | "Use a photo of 20 MB or less." |
| It is not a JPEG, PNG or WebP | "Use a JPEG, PNG or WebP photo." |
| It is one of these but damaged, cut off, or has too many pixels to be processed | "This photo can't be read. Try another one." |
| Anything else fails | "Something went wrong. Please try again." |

- One message is shown at a time, the first that applies in this order. It is in the photo section, below the photo or the "Add photo" button, in the way the app shows errors, and is announced to screen readers. It goes away with the next attempt.

### The photo section

- It is the first section of the plant's page, below the link "Plants" and above the name.
- **Without a photo** it is a low strip with the leaf and the button "Add photo".
- **With a photo** it is a frame of 4:3, as wide as the content column, filled from the middle of the picture. At 390 px the frame is about 270 px high, so the name below it is in view.
- On the picture, in a corner, is a button with the accessible name "Photo actions". Its background is solid, so it is readable on any photo. Its menu holds "Change photo" and "Remove photo", with "Remove photo" in red.
- "Add photo" and "Change photo" open the device's own picker. Choosing a picture saves it at once. Closing the picker without choosing changes nothing. Changing does not ask for confirmation.
- While a photo is being saved, the button that started it, "Add photo" or "Photo actions", shows a spinner and is disabled. When changing, the old photo stays in view until the new one is saved.
- The page stays where it is and shows the toast "Photo added.", "Photo changed." or "Photo removed."
- "Remove photo" opens a confirmation in the same form as for a plant: the title `Remove the photo of <name>?` with the plant's name in it, the text "This can't be undone." and the buttons "Cancel" and "Remove". When removing fails, the confirmation shows the message.
- Tapping the picture opens the whole, uncut picture on an overlay that fills the screen, as large as fits. It has a button with the accessible name "Close", and Escape closes it too. Afterwards the focus is back on the picture. There is no zoom of our own.
- For screen readers the picture is `Photo of <name>`, with the plant's name in it. The overlay has the same words as its title, not visible.
- When the plant was removed elsewhere in the meantime, adding or changing its photo shows "Plant not found". Removing a photo that is already gone ends as if it had just been removed.

### The list

- The small copy stands where the leaf is, in exactly the leaf's shape and size as built: a square with rounded corners. Rows do not move, and rows with and without a photo match. The leaf itself stays as it is.
- The picture in a row is silent for screen readers, as the name is beside it.
- A new, changed or removed photo is right in the list the next time it is opened, without reloading.

### Documents

- `docs/design.md` gains the frame, the picture in the leaf's place in rows, and that buttons on a photo have a solid background. The order of the page does not change.
- `README.md` says that a backup is a copy of the whole data folder, no longer only the database, and that a web server in front of leaflet must let uploads of a little over 20 MB through.

## Testing Decisions

What makes a good test, the rules for ports and data folders, and the two seams are those of `.agents/specs/1-plants/spec.md`. The existing tests are the example to follow. Nothing is mocked.

- **Seam 1: the running app in a browser** (`pnpm test:e2e`). Every user story has at least one test with its number in the name. In particular:
  - Adding a photo through the picker, changing it, removing it, and backing out of the question and of the picker.
  - A photo of several MB is accepted. This proves that the raised limit works in the production version.
  - A picture that its file says is turned, with a different colour in each corner, stands upright in the frame, in the whole picture and in the list.
  - The picture loaded from the app's address has no hidden data, although the uploaded one holds a place.
  - Each refused file shows its message and leaves the old photo: over 20 MB, a HEIC file, a text file named `.jpg`, and a JPEG that is cut off.
  - After changing or removing a photo, and after removing the plant, the old addresses give "not found".
  - The photo is there after the server was stopped and started on the same data folder. With a file deleted from the folder, the page and the list show the leaf.
  - A failure while saving is tested by stopping the server, as the existing tests do. The message appears and the old photo is there after the restart.
  - The automatic checks for contrast and sideways scrolling in light and dark gain these screens: the plant's page with a photo, the open photo menu, the open question, the whole picture, a refused file, and the list with and without photos. They include a name of 60 characters without a space and both a very light and a very dark photo.
  - One test at a wide size checks that the frame keeps its shape in the column.
- **Seam 2: the rules and data functions** (Vitest, part of `pnpm check`), with a real temporary data folder.
  - The sizes of both copies for an upright, a wide and a small picture, and that nothing is enlarged.
  - No hidden data in either copy. Recognising a file by its content, not its name.
  - The folder holds exactly the files of the photos in the database after adding, changing, removing a photo, removing a plant, a refused file, and a failure while saving.
  - A plant is removed even when a photo file is already gone.
  - The new migration on a database that already holds plants: nothing is lost, and no plant has a photo.

The test pictures are small and kept in the repo. They show nothing private, and the place in them is made up. Large ones are made while testing. The tests clean the photos up along with the plants, so that no test sees those of another.

A real iPhone cannot be tested automatically. The pull request says so under what is not proven, and asks the owner to try once to take a photo and once to choose one from the library.

## Out of Scope

- More than one photo for a plant, dated photos, and watching a plant grow.
- Adding a photo in the form for adding or editing a plant.
- Cropping, choosing the part shown, turning by hand, filters, and a zoom of our own.
- A preview before saving, and undoing a change or a removal.
- Converting HEIC, and keeping or downloading the original.
- Progress in percent, and uploading without a connection.
- Photos on the Today screen and for species.
- Recognising a plant or a problem from its photo.
- A login. As everywhere in version 1, whoever reaches the app can see the photos.
- Cleaning up files left behind when the machine stops in the middle of saving. They do no harm.

## Further Notes

- The owner takes the photos mostly straight from an iPhone. Files from a computer are the rarer case, and a HEIC file from there gets the message about the formats.
- A picture taken through the browser may not be saved in the iPhone's library. The app's copy can then be the only one, which is why the old photo must survive every failure.

## Open unknowns

None.
