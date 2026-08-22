# ココナラ (coconala.com) — endpoint reference

Established by direct observation on 2026-08-22. Notes, not a specification.

## Base

| | |
|---|---|
| Listing | `https://coconala.com/requests` — 単発の仕事 |
| Category | `https://coconala.com/requests/categories/<id>` |
| Page | `https://coconala.com/requests?page=<n>` |
| Detail | `https://coconala.com/requests/<id>` |
| robots.txt | Disallows `/login`, `/mypage`, `/register?`, `/services/add`, `/*?a8=`, `/*?_rsc=`. The public listing, the category paths and `?page=` are all permitted. |
| Terms | No clause on scraping, crawling or automated collection in `terms_user`, `terms_provider` or `guide_rule` — ~580,000 characters scanned. |

The line robots draws is the useful one: everything public is readable,
everything that acts on the platform is not. Applying stays manual.

## Both filters were verified by result set

Counts prove nothing — every page returns 40 cards.

| Check | Result |
|---|---|
| `/requests/categories/220` vs `/requests` | 1 shared id out of 40 |
| `/requests/categories/11` vs `/requests` | 0 shared ids out of 40 |
| `/requests?page=2` vs page 1 | 0 shared ids out of 40 |
| `/requests/categories/427` card categories | 40/40 report 資料・企画書作成 |
| `/requests/categories/274` card categories | 40/40 report 市場調査・データ収集代行 |

`?page=` working makes this the only portal in this repository that can page.
`/requests/2` is a 404; the parameter is the form that exists.

## Card markup

Vue 2 SSR — `window.__NUXT__` in its minified IIFE form, `data-server-rendered`,
`data-v-*` scoped-style attributes. The payload is **not** worth decoding: the
class names are readable BEM rather than build hashes, so the markup is the
easier and more durable anchor. Contrast バイトル, where hashed class names force
the payload route.

| Class | Field |
|---|---|
| `c-searchItemWrapper` | card container, one per request |
| `c-itemInfo_title` | title, wrapping an `<a>` to `/requests/<id>` |
| `c-itemInfo_category` | category name, wrapping an `<a>` to the category |
| `c-itemInfoUser_name` | buyer |
| `c-itemInfo_description` | body excerpt |
| `d-requestBudget` | 予算 — **the container, not `d-requestBudget_emphasis`** |
| `c-itemTileLine_emphasis` | proposal count |
| `c-itemTileLine_remainingDate` | `（8月24日まで）` |

No posting date appears anywhere on a card.

## Three ways this markup bites

**Classes are compound.** `class="c-itemTileLine c-itemTileLine_emphasis"` —
matching `class="name"` whole misses it, and every proposal count comes back
null. Split the attribute and test membership.

**The unit sits outside the emphasis span.**
`<span class="d-requestBudget_emphasis">5千</span>円未満` — reading the child
gives `5千`, a different amount. Read `d-requestBudget`.

**Vue emits `<!---->` everywhere.** A tag-depth walker that counts those as
opening tags never returns to depth zero, so a value runs on through the rest of
the page — the 募集期限 row swallowed the applicant list. Comments open nothing.

## Detail page

No JSON-LD at all. Two families of heading/content rows:

| Container | Heading | Content |
|---|---|---|
| `c-requestOutlineRow` | `c-requestOutlineRow_heading` | `c-requestOutlineRow_content` |
| `c-detailRow ` | `c-detailRowHeadingInner` | `c-detailRowContentText` |

Labels vary by request (予算 / 納品希望日 / 募集期限 / 募集内容 and others), so
read whatever rows are present rather than looking up a fixed list.

## Not established

The full category taxonomy. The ids the CLI documents are the ones that appeared
on a live listing, paired with their own link text. Others exist; pass the id.
