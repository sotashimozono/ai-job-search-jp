# mamaworks-cli

Command-line search for [mamaworks.jp](https://mamaworks.jp), 在宅 work priced
per job (案件単価) rather than per hour. Zero runtime dependencies.

## Run

```sh
bun run src/cli.ts --help
bun run src/cli.ts search -c data-entry --format table
bun run src/cli.ts detail 37902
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
| `src/helpers.ts` | throttled fetch with backoff and timeout, card chunking |
| `src/commands/search.ts` | category paths, microdata extraction |
| `src/commands/detail.ts` | JSON-LD and the posting's `<th>`/`<td>` table |

## Three things worth knowing before you read the code

**The card class appears twice per posting.** `p-recruit-index__result-box`
wraps both the card and a keyword strip beneath it, with a byte-identical class
attribute, so splitting on the class alone turns 50 postings into 100 chunks.
The strip carries no link to the posting; that is what separates them, and it is
what `splitJobCards` tests for.

**Do not trust `baseSalary.value.unitText`.** Job 37902 declares `MONTH`
9,900–19,800 while its 報酬 row reads `1シートでの納品（30データ）…
画像編集＋進捗入力：660円／件` — a per-item rate. 30 × 660 = 19,800, so the
range is per *sheet*. Three sources, three different units for one posting; the
free text is the one that has been right every time it was checked. `detail`
returns both, and the field carries a comment saying which wins.

**`detail` reads the posting table, not the prose.** The body is a `<th>`/`<td>`
table and the whole posting sits inside it, so labels come from the page rather
than a fixed list — one posting carries 契約形態 and 就業場所, another 選考期間
and 支給対象品目. Two bugs came from the fixed-list version this replaced: the
last section ran past the table into the related-jobs list, and the marker added
to stop it (`応募する（新規会員登録）`) also occurs in the page *header*, above
the body, so cutting there discarded the posting entirely. Both are pinned in
`tests/detail.test.ts`.

That table is also the only place 必須スキル and 歓迎スキル appear — neither the
card nor the JSON-LD carries them, so nothing in `search` output speaks to
whether a posting is open to you.
