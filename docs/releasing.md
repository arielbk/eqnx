# Releasing EQNX

Integrate reviewed work into main before releasing. Keep the source commit,
package version, tested tarball and release record tied together. Repository
renaming does not require republishing an existing version.

A release includes publishing the CLI and deploying the hosted board at
`https://app.eqnx.ai`. Complete both before reporting the release as done.
Publishing to npm does not deploy the hosted board.

## Verify the candidate

Use the pinned pnpm version and Node 22.13 or later. Run from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm check-types
pnpm lint
pnpm build
pnpm -r --if-present test
pnpm test:evals
pnpm --filter @trace/web build:hosted
```

The CLI's packaging test project runs after the parallel tests and serializes
the two suites that rebuild dist. Keep this ordering when editing test config.
Hosted and bundled builds have separate output directories.

Update apps/cli/package.json and CHANGELOG.md in the release PR. Use the release
script with an explicit version and --dry-run to build and pack the candidate:

```sh
pnpm release:eqnx -- --version X.Y.Z --dry-run
shasum -a 256 dist/releases/eqnx-cli-X.Y.Z.tgz
```

Test that tarball with an isolated installation, then merge the release PR.

## Publish

Tag the exact merged commit and push the tag:

```sh
git tag -a vX.Y.Z -m "EQNX CLI X.Y.Z" <commit>
git push origin refs/tags/vX.Y.Z
```

The [Publish workflow](../.github/workflows/publish.yml) checks that the tag
matches the package version and is on main, runs the tests, and packs the CLI.
It then waits for a maintainer to approve the `npm` environment. Before
approving, download the `package` artifact from the run and test it with an
isolated installation. Approving publishes that same file.

Wait for npm processing, verify the latest tag, download the registry tarball
to a fresh directory and compare its checksum with the one in the run summary.
Create the GitHub release for the tag with that tarball and validation notes.
Never republish or retarget an existing version/tag. If a run fails before
publishing because the code needs a fix, release the fix as a new version.

## Hosted deployment

The hosted board is deployed separately by the maintainer. Deploy it from the
release's exact source commit, and record that commit and the deployment ID.
A client release and a static deployment are separate operations.

Verify the production URL, not just the deployment preview: its HTML and
scripts match the build, a direct task route works, and the security headers
match. If deployment or verification is blocked, report the release as
incomplete and say which part is pending.

## Completion checklist

- [ ] Candidate checks and isolated tarball smoke passed.
- [ ] Release PR merged; exact source commit and artifact checksum recorded.
- [ ] npm latest points to the release; registry tarball checksum matches.
- [ ] Tag and GitHub release identify the exact source commit.
- [ ] Hosted board deployed from that commit to production.
- [ ] `https://app.eqnx.ai` serves the matching build; hosted smoke passed.
- [ ] Deployment ID and verification results recorded in the release notes.

## Publishing authentication

npm trusts `publish.yml` in this repository, so publishing needs no token or
login. The trust is tied to the repository and the workflow's filename: rename
either and it must be set up again in the package settings on npm. npm drops a
new trusted publisher that has not published within two days. See the official
[npm trusted-publishing guide](https://docs.npmjs.com/trusted-publishers/).
