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

## Deploying

```sh
pnpm --filter @trace/web deploy:site --branch main
```

This uploads `apps/web/dist-site` to the `eqnx-site` Cloudflare Pages project.
Old board links on the apex (`/task/…`, `/tasks`, `/archived`) forward to
`app.eqnx.ai` through `site/public/_redirects`.
