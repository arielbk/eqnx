# The product page

`https://eqnx.ai` is a static page in `apps/web/site`. It is a second Vite entry
beside the board, so the pieces of the app on it are the app's own components,
fed by one in-page demo workspace (`site/demo/task-store.ts`). Nothing on it makes a
network request for data.

```sh
pnpm --filter @trace/web dev:site     # http://localhost:3100
pnpm --filter @trace/web build:site   # apps/web/dist-site, prerendered
```

The design is the Paper board "Round 9 · A · Dawn, cut behind the card". Every
section reads the same demo store, so what happens in one shows in the others:

- Re-enter on the first task runs an agent, and the caption under it tells the
  story. The list, the plan's checkboxes and the terminal move on with it.
- Tasks open from the list, documents open from their own list, and both close.
- The terminal takes any prompt (`site/demo/ask.ts`). The offline task asks a
  question first and starts once it is answered; "start over" resets it all.

Nothing on the page shrinks when pressed: `site.css` turns off the app's press
scale and darkens the control instead.

The domain
is written in `site/links.ts` and in the head of `site/index.html`.
`site/public/og.png` is a screenshot of the hero: retake it when the hero changes.

Old board links on the apex (`/task/…`, `/tasks`, `/archived`) forward to
`app.eqnx.ai` through `site/public/_redirects`.

`/` sends a browser with the cookie `eqnx_app=1` to the app; `/home` always
shows the page. The redirect is `site/edge/worker.ts`, which the site build
writes to `dist-site/_worker.js`; `site/public/_routes.json` limits it to `/`.
Don't add an `apps/web/functions` folder: the board deploys from the same
directory and would ship it.
