# Writing a spec

Flywheel builds what the spec says, and the reviewer judges the work by it. Most of the result is decided here.

## Where it goes

For issue 12, with a short name of your choice:

- the branch `spec/12-greeting`
- the file `.agents/specs/12-greeting/spec.md` on it

The number must be the issue's, and the part after `spec/` must be the folder's name. One issue has one spec branch.

## Template

It passes the check as it is, so replace the text and keep the headings.

````markdown
# Greeting

## Problem Statement

People who open the app do not see whether they are signed in.

## Solution

The start page greets them by name.

## User Stories

1. As a signed-in user, I want to see my name on the start page, so that I know which account I use.
2. As a visitor, I want to see "Welcome" and a link to sign in, so that I know what to do next.

## Implementation Decisions

- The name comes from the session. No new request is made.

## Testing Decisions

- The seam is the start page as a browser shows it: one test signed in, one as a visitor.

## Out of Scope

- Changing the name.

## Further Notes

None.

## Open unknowns

None.
````

## What is checked before work starts

- All eight sections are there, with these names and `##`.
- User stories are numbered from 1, without gaps.
- `Testing Decisions` says at which seam the work is tested, and has the word "seam" in it. A seam is a place where a test
  can use the code from outside: a page, an API, a command, a function.
- `Open unknowns` is empty, or says "None". Settle questions before you start.
- In a [hub](configuration.md#several-repos), a section `Repos` says which repos change.

If something is missing, a comment on the issue says what. Push a fix to the spec branch, and it starts by itself.

## What makes a good one

- **Start small.** Your first one should be something that you could build in an hour or two.
- **Write stories that can be seen to work.** Each gets a verdict and proof. "The code is cleaner" cannot be shown.
- **Write down what you would be annoyed to see decided otherwise**, and leave the rest open.
- **Use `Out of Scope`** for what an eager colleague would add.
