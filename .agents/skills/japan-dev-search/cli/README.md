# japan-dev-cli

Command-line search for [japan-dev.com](https://japan-dev.com), English-language
developer roles at companies in Japan. Zero runtime dependencies.

## Run

```sh
bun run src/cli.ts --help
bun run src/cli.ts search -c remote --format table
bun run src/cli.ts detail /jobs/amptalk/amptalk-sr-software-engineer-ai-product-lg2ani
```

The id above comes from `search` output and is only there to show the form —
a posting expires. `bun run ../../../../tools/smoke_portals.ts` composes a live
one instead.

## Test

```sh
bun test
```

Fixture-based, **no network requests**, safe to run in a loop.

## The one thing to know before reading the code

**Category paths filter. Query parameters do not.** The site accepts `?query=`
and returns the unfiltered listing. That is not visible from the card count —
both come back with about 40 — only from comparing the titles. `../url-reference.md`
records the comparison so nobody re-derives it.
