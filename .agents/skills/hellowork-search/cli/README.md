# hellowork-cli

Command-line search for
[HelloWork Internet Service](https://www.hellowork.mhlw.go.jp/), Japan's public
employment service. Zero runtime dependencies — `bun` and `fetch` only.

## Run

```sh
bun run src/cli.ts --help
bun run src/cli.ts search --location 東京 --employment parttime --format table
bun run src/cli.ts detail 13010-91690661
```

The id above comes from `search` output and is only there to show the form —
a posting expires. `bun run ../../../../tools/smoke_portals.ts` composes a live
one instead.

## Test

```sh
bun test
```

The suite covers parsing and flag handling against fixtures and makes **no
network requests**, so it is safe to run in a loop. Live behaviour is documented
in `../url-reference.md` rather than asserted in tests, because the portal's
result counts change daily.

## Layout

| File | Role |
|---|---|
| `src/cli.ts` | flag parsing, help text, command dispatch |
| `src/helpers.ts` | throttled fetch with backoff, HTML chunking, entity decoding |
| `src/commands/search.ts` | form construction, card parsing, prefecture vocabulary |
| `src/commands/detail.ts` | detail-page id map and extraction |

## Two things worth knowing before you read the code

**The 3-second delay is deliberate and unconfigurable.** See the Librahack note
in `../SKILL.md`.

**`--query` is a client-side filter.** The portal's own free-word inputs reject
every form this CLI can construct; the attempts and diagnostics are written up
in `../url-reference.md`. The JSON output sets `meta.queryMode` to
`"client-side"` whenever the flag is in use, so a consumer can tell the
difference between "no results in the corpus" and "no results on this page".
