# The product page

`https://eqnx.ai` is a static page in `apps/web/site`. It is a second Vite entry
beside the board, so the pieces of the app on it are the app's own components,
fed by one in-page demo task (`site/demo/task-store.ts`). Nothing on it makes a
network request for data.

```sh
pnpm --filter @trace/web dev:site     # http://localhost:3100
pnpm --filter @trace/web build:site   # apps/web/dist-site, prerendered
```

The design began as the Paper board "A2 · Everything for a task, livelier"; the
code has moved on from it since. The domain
is written in `site/links.ts` and in the head of `site/index.html`.
`site/public/og.png` is a screenshot of the hero: retake it when the hero changes.

Old board links on the apex (`/task/…`, `/tasks`, `/archived`) forward to
`app.eqnx.ai` through `site/public/_redirects`.

`/` sends a browser with the cookie `eqnx_app=1` to the app; `/home` always
shows the page. The redirect is `site/edge/worker.ts`, which the site build
writes to `dist-site/_worker.js`; `site/public/_routes.json` limits it to `/`.
Don't add an `apps/web/functions` folder: the board deploys from the same
directory and would ship it.
