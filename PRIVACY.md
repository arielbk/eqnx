# What EQNX counts

EQNX counts a few things to learn whether it is useful. The counts go to
[PostHog](https://posthog.com), on its servers in the EU. This page lists all of
them. The [privacy policy](https://eqnx.ai/privacy) covers everything else an
account stores.

## On your computer: nothing

The `eqnx` command, its agent plugins and the board it opens have no analytics in
them. Without an account EQNX sends nothing.

## The product page, eqnx.ai

- a page view
- copying the install command
- opening the app or GitHub from the page

Each comes with the usual browser details: page address, referrer, browser,
operating system, screen size, language and timezone. There are no cookies,
nothing is stored in your browser, and the counts are not tied to an account.
[The code](apps/web/site/analytics.ts)

## Your EQNX Cloud account

These are counted only once you sign in. To stop all of them, turn off "Count how
I use EQNX" in your account settings:

| Counted                      | When                                            |
| ---------------------------- | ----------------------------------------------- |
| Signing up                   | Your account is created                         |
| Opening the board            | You open app.eqnx.ai, or come back another day  |
| Opening a task, viewing a doc | You open one on app.eqnx.ai                    |
| Archiving a task             | You archive one on app.eqnx.ai                  |
| Syncing                      | A machine sends tasks, about once a day         |
| Connecting a chat app        | You approve one                                 |
| Using a chat app             | About once a day, as Claude, ChatGPT or "other" |

Each is the event, the time and your account's random id, which shows whether
the same account comes back. It never includes your name or email, a device
name, or anything about your tasks and docs: no titles, names, paths, addresses
or content. [The board's code](apps/web/src/lib/usage.ts)

## Everywhere

- IP addresses are not stored with the counts.
- There are no session recordings and no automatic click tracking.
- If your browser sends Do Not Track or Global Privacy Control, nothing you do in
  it is counted. Syncing and using a chat app don't go through your browser, so
  those still are, unless you turn counting off in your account settings.
