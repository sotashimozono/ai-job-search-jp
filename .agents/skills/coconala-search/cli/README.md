# coconala-search-cli

Command-line search for [coconala.com/requests](https://coconala.com/requests),
ココナラの単発の仕事 — one-off jobs a buyer posted with a budget they set. Zero
runtime dependencies.

## Run

```sh
bun run src/cli.ts --help
bun run src/cli.ts search -c 427 --format table
bun run src/cli.ts detail 5226068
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
| `src/helpers.ts` | throttled fetch with backoff and timeout, card splitting, `classValue` |
| `src/commands/search.ts` | category paths, card fields, sorting |
| `src/commands/detail.ts` | heading/content rows on a request page |

## The one function to read first

`classValue` in `src/helpers.ts`. Everything else here is thin; this is where the
portal's three traps live, and all three were shipped wrong before being fixed:

1. **Compound classes.** The attribute is `c-itemTileLine c-itemTileLine_emphasis`,
   so matching `class="name"` whole misses it. Every proposal count was null.
2. **Element boundaries.** Reading a fixed number of characters cuts through the
   middle of the *next* element and leaves half a tag in the text — a job title
   came back with `<button type="button" class="c-item` stuck to it. So it walks
   forward counting tag depth and stops at the matching close.
3. **`<!---->`.** Vue's SSR emits empty comments throughout. Counting them as
   opening tags left the depth permanently above zero, and the 募集期限 row ran
   on through the applicant list and everything after it.

The void-element branch also inserts a separator, because the detail body marks
its line breaks with `<br>` (the content carries a `nl2br` class) and dropping
them silently joined sentence to sentence. `tests/parsing.test.ts` pins all four.

Endpoint notes, including how the category and page filters were verified, are
in `../url-reference.md`.
