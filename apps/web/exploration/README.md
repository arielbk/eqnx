# Board exploration

[Bombadil](https://github.com/antithesishq/bombadil) clicks around the board by
itself, about 25 steps a second, and checks the properties in `board.properties.ts`
after every step. It finds what nobody thought to write a test for.

It needs Chrome and the Bombadil 0.9.0 binary, which is not a dependency of this
repo. For an Apple silicon Mac:

```sh
curl -fL -o ~/.local/bin/bombadil https://github.com/antithesishq/bombadil/releases/download/v0.9.0/bombadil-aarch64-darwin
shasum -a 256 ~/.local/bin/bombadil # 032a89982290e4170f04ef723b8773d452eae7b18e00eeb7c7befb3a1209a837
chmod +x ~/.local/bin/bombadil
```

Then, from the repo root:

```sh
node apps/web/exploration/run.ts
```

This builds the board, seeds a throwaway store for each size, and explores at
390px and 1440px at once for 45 seconds (`--seconds` changes that). It never
opens `~/.trace` or `~/.trace-demo`. It exits with 2 when a property broke, and
prints where the logs are. Set `BOMBADIL` if the binary is not on your `PATH`.

`bombadil trace <file>.trace --screenshots <new folder>` shows each step.

## A board that is already running

```sh
BOARD_COOKIE='name=value' node apps/web/exploration/run.ts --origin https://board.example
```

Leave the cookie out if the board needs none. The sizes run one after the other,
because they share the board. Exploration archives, pins, edits and moves
whatever it finds, so only point it at data you can lose. It never clicks
anything that reads like signing in, signing out or deleting. The cookie is visible to other
processes on the machine while it runs.

## Changing the properties

- A step takes about 40ms. A fault with a time limit would be clicked away from
  before the limit ran out, so exploration waits while anything is unsettled. A
  new property with a time limit belongs in `observe` too.
- Break the board on purpose and see the new property fail before trusting it.
- `board.properties.ts` is not type-checked here. That needs the
  `@antithesishq/bombadil` package. Bombadil itself runs the file without it.
