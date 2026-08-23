# baitoru-cli

Command-line search for [baitoru.com](https://www.baitoru.com), part-time,
在宅ワーク and 内職 work across Japan. Zero runtime dependencies.

## Run

```sh
bun run src/cli.ts --help
bun run src/cli.ts search -p tokyo -o dataentry -c remote --format table
bun run src/cli.ts detail 163085993
```

The id above comes from `search` output and is only there to show the form —
a posting expires. `bun run ../../../../tools/smoke_portals.ts` composes a live
one instead.

## Test

```sh
bun test
```

Fixture-based, **no network requests**, safe to run in a loop. `fetch` and
`setTimeout` are stubbed, so the retry and timeout tests neither reach the site
nor wait out a real backoff.

## Layout

| File | Role |
|---|---|
| `src/cli.ts` | flag parsing, help text, command dispatch |
| `src/helpers.ts` | throttled fetch with backoff and timeout, result shape |
| `src/turbostream.ts` | React Router payload decoding |
| `src/commands/search.ts` | path construction, listing extraction |
| `src/commands/detail.ts` | JSON-LD extraction from a posting page |

## Three things worth knowing before you read the code

**The markup is deliberately not parsed.** Class names are CSS-module hashes
that change on every build. The listing comes from the React Router
turbo-stream payload instead, which decodes to objects with real field names.

**Dereference that payload exactly once.** Values in a turbo-stream object are
*indices* into the flat array. Resolving a result again treats a numeric payload
— a wage — as another index, and the amount silently disappears. This CLI
shipped that bug once after `../url-reference.md` had already described it, so
`tests/turbostream.test.ts` pins the rule.

**A search result has no date, closing date, body or employer link.** バイトル
publishes none of them on a card or in the payload — checked against the decoded
objects rather than the markup, because a timestamp would be a number and a text
search for 掲載 would miss it. The keys are emitted as null, and `detail`
supplies all four from the posting's JSON-LD. Its `hiringOrganization.sameAs` is
the employer's own website, which no other portal in this repository exposes.

One consequence worth stating separately: the posting URL is `cardUrl` from the
payload, not a path built from the id. `/job/<id>/` is a 404 on this site. This
CLI emitted that form until the payload was compared against what was being
returned, so every result carried a dead link; `tests/detail.test.ts` guards
against the reconstruction coming back.
