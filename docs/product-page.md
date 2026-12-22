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

## Going live

Host it in the Cloudflare account that manages the `eqnx.ai` zone. That is not
the account that hosts the board (`eqnx-app`), and Pages wants an apex domain's
zone in its own account.

1. `npx --yes wrangler@4.110.0 login` to that account, then `whoami` to check.
2. `npx --yes wrangler@4.110.0 pages project create eqnx-site --production-branch main`
3. `pnpm --filter @trace/web deploy:site --branch main`, then check the
   `*.pages.dev` address it prints.
4. In the dashboard, open the project's **Custom domains** and add `eqnx.ai`.
   Replace the existing apex DNS record if it asks.
5. In the `eqnx.ai` zone, delete the rule that sends `eqnx.ai` to
   `https://app.eqnx.ai`. Leave the `app` CNAME alone.

Until step 5 the redirect wins, so nothing changes for visitors before then.
Then check that `https://eqnx.ai` answers 200 with the page and that
`https://app.eqnx.ai` still serves the board. Old board links on the apex
(`/task/…`, `/tasks`, `/archived`) keep forwarding through `site/public/_redirects`.
