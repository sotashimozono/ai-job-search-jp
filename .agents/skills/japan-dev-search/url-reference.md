# japan-dev.com — endpoint reference

Established by direct observation on 2026-08-22. Update whenever the parsing
anchors move.

## Base

| | |
|---|---|
| Listing | `https://japan-dev.com/jobs` |
| Category listing | `https://japan-dev.com/<category>` |
| Detail | `https://japan-dev.com/jobs/<company>/<slug>` |
| Method | GET |
| robots.txt | Permits everything except two blog assets. The job surface is allowed. |

Listings are Algolia InstantSearch rendered **server-side**
(`ais-InstantSearch--ssr`), so the cards are present in the HTML.

## Category paths filter. Query parameters do not.

This is the same trap Wantedly sets, and it costs a round of debugging if you
assume otherwise. Compared by result set rather than by count:

| Request | Titles returned | Overlap with `/jobs` |
|---|---|---|
| `/jobs` | 60 | — |
| `/partial-remote-jobs-in-japan` | 60 | **50** — genuinely a different slice |
| `/jobs?query=rust` | 60 | **60** — identical, the parameter did nothing |

`?page=` behaves the same way: accepted, ignored. Filtering by anything other
than a category path happens client-side after hydration.

Counting cards is not enough to tell: `/jobs` returned 40 `li.job-item` and
`/partial-remote-jobs-in-japan` returned 39, which looks like a filter working.
Comparing the actual titles is what shows `?query=` doing nothing.

## Categories

```
ai backend design devops front-end full-stack go ios java javascript kotlin
manager ml other php python qa rails react remote ruby rust security sre swift vue
```

Each is `<name>-jobs-in-japan`, plus `japan-jobs-relocation` and
`partial-remote-jobs-in-japan` which do not follow that pattern.

## Card structure

One posting per `<li class="job-item">`:

| Field | Anchor |
|---|---|
| title | `<a class="job-item__title">` text |
| url | that anchor's `href`, `/jobs/<company>/<slug>` |
| company | `<div class="job-item__contract-type">` — company and tagline joined by `・` |
| tags | `<div class="job__tag-desc">` — salary band, remote status, location |

A rendered card reads:

```
Sr. Software Engineer (AI Product) | amptalk・Effective sales tools
Apply from Abroad | ¥6M ~ ¥10M | Partial Remote | Tokyo
```

**Salary is stated**, which is unusual for postings in Japan and is the main
reason this portal is worth carrying alongside HelloWork.

## Scope

English-language developer roles at companies operating in Japan. The corpus is
small — a few hundred, against HelloWork's three-quarters of a million — so
client-side keyword filtering over one or two category pages covers a
meaningful fraction of it, unlike on HelloWork where it covers almost nothing.
