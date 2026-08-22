# HelloWork Internet Service — endpoint reference

Everything here was established by direct observation against the live site on
2026-08-21, plus the parameter vocabulary published by the prior art listed at
the bottom. Update this file whenever the parsing anchors move.

## Base

| | |
|---|---|
| Search endpoint | `https://www.hellowork.mhlw.go.jp/kensaku/GECA110010.do` |
| Detail base | `https://www.hellowork.mhlw.go.jp/kensaku/` |
| Method | **POST**, `application/x-www-form-urlencoded` |
| Session | **Not required.** A bare POST returns results; no cookie jar, no CSRF token. |
| Charset | UTF-8 (`<meta charset="utf-8">`) |
| robots.txt | **Does not exist** (the path returns the site's HTML error page, not a robots file). No directive prohibits these paths. |

The site is a Struts application: every screen is a `.do` endpoint driven by a
form post, and the screen carries a large set of constant fields that must be
echoed back. Those are listed under "Constants" below.

## Rate limiting is mandatory, not advisory

The prior-art scraper sleeps 3 seconds between requests with the comment
`岡崎市立中央図書館事件対策` — a reference to the Librahack case, in which a
person was arrested in Japan for requesting a public library system too
quickly. The request rate was later judged unremarkable, but the arrest still
happened. Treat a conservative delay as a correctness requirement of this
skill, not a nicety. This CLI defaults to **3000 ms between requests** and does
not expose a flag to lower it.

## Constants (echo these on every search POST)

```
action        = searchBtn
screenId      = GECA110010
maba_vrbs     = infTkRiyoDantaiBtn,searchShosaiBtn,searchBtn,searchNoBtn,searchClearBtn,dispDetailBtn
preCheckFlg   = false
searchBtn     = 検索
summaryDisp   = true
searchInitDisp= 0
```

## Search parameters

**The parameter names published by the 2024 prior art are stale.** The live form
no longer contains `tDFK1CmbBox`, `siku1Hidden`, `nenreiInput` or the `sKGYBRUI*`
family; location moved to a modal picker backed by a hidden field. Names below
were read off the live form on 2026-08-21, and each filter marked verified was
confirmed by observing the result count change.

| Param | Meaning | Values | Verified |
|---|---|---|---|
| `kjKbnRadioBtn` | 求人区分 | `1` 一般 / `2` 新卒・既卒 / `3` 季節 / `4` 出稼ぎ / `5` 障害のある方のための求人 | — |
| `ippanCKBox` | 一般求人の雇用形態（複数可） | `1` フルタイム / `2` パート | **yes** |
| `sGSYACKBox` | 障害者求人の雇用形態（複数可） | `1` フルタイム / `2` パート | — |
| `todohukenHidden` | 就業場所 都道府県（最大 3） | `01`–`47` 北から順 / `59` 海外 | **yes** |
| `ensenHidden` | 就業場所 沿線 | modal-selected | — |
| `roudousijyoHidden` | 労働市場 | modal-selected | — |
| `kiboSuruSKSU1Hidden` .. `3Hidden` | 希望する職種 | 大分類 + 詳細（最大 5） | — |
| `kJNoJo1`–`5` / `kJNoGe1`–`5` | 求人番号 | 5 桁 / 8 桁 | — |
| `jGSHNoJo` / `jGSHNoChuu` / `jGSHNoGe` | 事業所番号 | | — |

Counts observed, 求人区分 = 一般:

| Query | Hits |
|---|---|
| no location, フルタイム | 748,363 |
| `todohukenHidden=13` 東京, フルタイム | 70,493 |
| `todohukenHidden=47` 沖縄, フルタイム | 9,371 |
| `todohukenHidden=13` 東京, パート | 39,278 |

## Occupation codes: the real keyword axis, on a second screen

The taxonomy is 厚生労働省編職業分類, published by HelloWork itself at
`https://www.hellowork.mhlw.go.jp/info/mhlw_job_dictionary.html`:

| Level | Width | Example |
|---|---|---|
| 大分類 | 2 digits | `05` サービスの職業 |
| 中分類 | 3 digits | `055` 飲食物調理の職業, `056` 接客・給仕の職業 |
| 小分類 | `NNN-NN` | `056-03` |

The 15 major categories are `01` 管理的職業, `02` 研究・技術, `03` 事務的職業,
`04` 販売・営業, `05` サービス, `06` 警備・保安, `07` 農林漁業, `08`
製造・修理・塗装・製図等, `09` 配送・輸送・機械運転, `10` 建設・土木・電気工事,
`11` 運搬・清掃・包装・選別等, `12` 法務・経営・文化芸術等, `13` 医療・看護・保健,
`14` 保育・教育, `15` 福祉・介護.

**Each category page carries 例示職業名** — a list of concrete job titles that map
to each 小分類, with explicit exclusions pointing at the correct code
(`☓ 訪問看護師［023-03］`). That is an official keyword-to-code dictionary,
which is exactly what a natural-language query needs in order to become a
server-side filter.

The detailed-search screen states outright that the code can be typed rather
than picked: 職業分類コードを直接入力することもできます.

### It lives on GECA110030, not GECA110010

The simple screen carries `kiboSuruSKSU1Hidden` but setting it filters nothing —
tried with `055`, `056-03` and the unrelated `040-01`, all returning zero cards.
The field is populated by `openShokushuAssist('3','kiboSuruSKSU1Hidden','kiboSuruSKSU1Label',true)`
and evidently needs its companion label, or is simply not read on that screen.

Occupation search belongs to the **detailed screen**, reached by POSTing
`action=searchShosaiBtn` to GECA110010:

```
https://www.hellowork.mhlw.go.jp/kensaku/GECA110030.do
screenId = GECA110030
```

It is a different form with 167 fields against the simple screen's 90. The
occupation code is split across two of them:

| Param | Meaning |
|---|---|
| `sKGYBRUIJo1` | 職業分類 中分類, 3 digits |
| `sKGYBRUIGe1` | 職業分類 小分類, 2 digits |
| `sKGYBRUI1Label` | display label, set alongside the code by the picker |

Slots 2 and 3 exist. The 2024 prior art listed these names; they were never
stale, they were simply on the other screen.

The screen also exposes filters the simple one lacks: `thkin` 賃金,
`holidayCKBox` 休日, `menkyoSkku1` 免許・資格, `nenreiInput` 年齢,
`koyoFltmCKBox` / `koyoPartCKBox` 雇用形態, `shgJnStaJiCmbBox` 就業時間.

### Constants for GECA110030

These differ from the simple screen and are what a POST needs. Guessing them by
analogy with GECA110010 yields HTTP 200 and zero cards, which looks like "no
matches" rather than "malformed request" — read them off the live form instead.

```
action      = searchBtn
screenId    = GECA110030
maba_vrbs   = infTkRiyoDantaiBtn,searchKantanBtn,searchBtn,searchNoBtn,searchClearBtn,dispDetailBtn,kyujinhyoBtn,checkedKyujinViewBtn,checkedKyujinhyoIppanBtn,checkedKyujinhyoDsBtn
searchBtn   = " 検索する"      (leading space is part of the value)
preCheckFlg = false
searchClear = 0
summaryDisp = false            (the simple screen sends true; false here)
searchInitDisp = 0
```

Reach the screen by POSTing `action=searchShosaiBtn` to GECA110010, or post to
GECA110030 directly — no handoff state is required.

### Verified: occupation codes filter server-side

求人区分 一般, `todohukenHidden=13` 東京:

| Query | Hits | First results |
|---|---|---|
| no occupation filter | 109,771 | — |
| `sKGYBRUIJo1=055` 飲食物調理 | 7,735 | 保育園給食業務責任者, 保育園給食業務員 |
| `sKGYBRUIJo1=056` 接客・給仕 | 4,462 | — |
| `sKGYBRUIJo1=055` + `sKGYBRUIGe1=01` | 782 | 居酒屋キッチンスタッフ, 調理員 |

Both levels work and the postings match the category. **This is the axis a
natural-language query has to be translated onto**: map the user's words to one
or more 中分類/小分類 codes using the 例示職業名 lists, filter server-side over
the whole corpus, then refine client-side if needed.

### 雇用形態 is two levels, and the lower one does not stand alone

| Param | Meaning | Values |
|---|---|---|
| `ippanCKBox` | primary choice | `1` フルタイム / `2` パート |
| `koyoFltmCKBox` | subdivides フルタイム | `1` 正社員 / `2` 正社員以外 / `3` 有期雇用派遣 / `4` 無期雇用派遣 |
| `koyoPartCKBox` | subdivides パート | `5` パート労働者 / `6` 有期雇用派遣パート / `7` 無期雇用派遣パート |

`ippanCKBox` is the same field the simple screen uses. The form states the
dependency in red text next to the control: 雇用形態 is only settable when
求人区分 selects a フルタイム variant. **Sending a `koyoFltmCKBox` or
`koyoPartCKBox` value without its `ippanCKBox` parent returns zero cards and no
error**, which is indistinguishable from a genuine no-match unless you know to
look. Always send the parent.

Counts, `sKGYBRUIJo1=055` 東京:

| Query | Hits |
|---|---|
| no employment filter | 7,735 |
| `ippanCKBox=2` パート | 4,081 |
| `ippanCKBox=1` フルタイム | 3,654 |
| `ippanCKBox=1` + `koyoFltmCKBox=1` 正社員 | 3,010 |

### Requirement filters

| Param | Meaning |
|---|---|
| `hynaMenkyoSkkuFumonCKBox=1` | 免許・資格不問 |
| `hynaKikntFumonCKBox=1` | 経験不問 |
| `grkiFumonCKBox=1` | 学歴不問 |
| `jdsMenkyoCKBox` | 普通自動車免許: `1` 必須 / `2` あれば尚可 / `3` AT限定可 / `4` 不問 |

東京, 一般: 109,771 → 55,583 with 免許・資格不問 → 30,419 with all three.

Note what these select. `hynaMenkyoSkkuFumonCKBox` keeps only postings that
state **no** qualification bar, so a posting whose bar is soft — 資格は尚可 —
is excluded alongside the hard ones. When the question is "could I do this job
anyway", leave the flag off and read 必要な免許・資格 on the detail page
instead; only 普通自動車免許 has an あれば尚可 value exposed as a filter.

## Free-word search: unresolved

The form carries two free-text inputs, `freeWordInput` and
`nOTKNSKFreeWordInput`, plus `freeWordRadioBtn` (`0`/`1`) and `freeCKBox`
(`1`–`5`). **No combination tried produces a result set.** Every attempt returns
`エラーがあります` with an empty hit count.

Tried and rejected:

- both field names, independently
- request bodies encoded as UTF-8, Shift_JIS and EUC-JP
- with and without `freeWordRadioBtn=0`
- with and without `freeCKBox=1`

Two diagnostics narrow it down. An ASCII value round-trips cleanly — `ABC` is
echoed back intact — so transport encoding is not the fault, at least for ASCII.
And the blocking message is `…に記載されている求職番号を入力してください`, a
**求職番号** (job-seeker number) complaint rather than a job-search one. Screen
`GECA110010` appears to host fields belonging to more than one form, so the
free-word input probably sits in a sibling form that demands its own required
field, or needs a different `action` value.

Until this is understood, search by 都道府県 + 雇用形態 + 職種 code. That is how
the site's own UI is driven; free text is the exception there, not the norm.
## Detail pages: partially populated over a bare GET

Detail is a **GET**, not a POST:

```
GECA110010.do?screenId=GECA110010&action=dispDetailBtn&kJNo=<13 digits>
```

It returns HTTP 200 and the full page skeleton, and the element ids below are
all present. **Most of them are empty.** Fetched cold, a detail page populates
求人番号 / 受付年月日 / 紹介期限日 / 受理安定所 / 求人区分 / 学歴 / 必要な経験 /
必要な免許・資格 and leaves 事業所名, 職種, 仕事内容, 所在地, 就業場所, 賃金 and
雇用期間 holding `&nbsp;`.

The parser is not at fault — the markup really is
`<div name="jgshMei" id="ID_jgshMei">&nbsp;</div>`. The body fields appear to
need the list context the site carries over from a search POST. Reaching them
probably means POSTing from the result page with the row's `kyujinCKBox` value
rather than following the link cold.

This matters less than it looks: the search result cards already carry 職種,
事業所名, 就業場所 and 仕事の内容, so `search` returns most of what `detail`
would add. `detail` is still worth calling for 学歴, 必要な経験 and
必要な免許・資格, which the cards omit.


## Pagination does not work, and page one is all you get

**Verified 2026-08-22, and this corrects an earlier claim in this file.**

The result page carries the machinery — `fwListNowPage`, `fwListNaviDisp`,
`fwListNaviSort`, `fwListNaviCount` (the page total), and ＜前へ / 次へ＞ buttons
named `fwListNaviBtnPrev` / `fwListNaviBtnNext`. None of it advances a stateless
POST.

| Attempt | Result |
|---|---|
| `fwListNowPage=2` on GECA110010 | same 10 postings as page 1 |
| `fwListNowPage=3` on GECA110010 | same 10 postings as page 1 |
| `fwListNowPage=2` on GECA110030 | same 50 postings as page 1 |
| `action=fwListNaviBtnNext` on GECA110030 | **zero** cards |

The last row is the informative one: naming the navigation button as the form
action does not error, it returns an empty result set. Paging evidently needs
server-side search state that a fresh POST does not carry.

**An earlier version of this file listed `fwListNowPage` as "1-indexed page
number" in a table next to parameters that had been confirmed by watching hit
counts change. It had not been tested.** Sending it looks like it works —
HTTP 200, fifty cards, no error — and a sweep across five pages returns the same
fifty postings five times over. Nothing in the response says so.

Until a session-carrying flow is worked out, treat the corpus as **the first
page only**: 50 postings per query at `fwListNaviDisp=50`. That is enough when a
filter narrows the results to a few dozen, and useless when it does not. Narrow
with 職業分類コード, 都道府県 and 雇用形態 rather than trying to page through.

## The requirement fields are not the requirements

`ID_hynaKiknt` (必要な経験) and `ID_hynaMenkyoSkku` (必要な免許・資格) report the
portal's structured flags. The 求人票 states the actual hiring bar in a separate
free-text column, **必要な経験・知識・技能等（必須）**, which no endpoint reached
here exposes.

Confirmed on 13010-89663561:

```
detail →  必要な経験        経験不問
          必要な免許・資格   資格不問

求人票 →  必要な経験・知識・技能等（必須）
          ・経理経験者もしくはクラウド会計ソフトでの会計入力業務
          ・会計事務所勤務経験もしくは簿記２級
```

The same posting reports 経験不問 and demands 簿記2級.

`hynaKikntFumonCKBox` and `hynaMenkyoSkkuFumonCKBox` filter on the structured
flags, so they inherit the discrepancy: a result set built with them still
contains postings with hard requirements. That is the portal's own behaviour —
its UI offers exactly these two checkboxes — not a parsing fault.

Neither route reaches the free text. A cold GET returns the detail skeleton with
the body empty, and `action=dispDetailBtn` posted to GECA110030 returns 5 KB
containing none of the field ids. The 求人票 has to be read in a browser.

## Detail page field IDs

The detail page tags every value with a stable `id`. This map comes from the
prior art and was spot-checked against a live page.

| id | Field |
|---|---|
| `ID_kjNo` | 求人番号 |
| `ID_uktkYmd` | 受付年月日 |
| `ID_shkiKigenHi` | 紹介期限日 |
| `ID_juriAtsh` | 受理安定所 |
| `ID_kjKbn` | 求人区分 |
| `ID_jgshMei` | 事業所名 |
| `ID_szci` | 所在地 |
| `ID_hp` | ホームページ |
| `ID_sksu` | 職種 |
| `ID_shigotoNy` | 仕事内容 |
| `ID_koyoKeitai` | 雇用形態 |
| `ID_koyoKikan` | 雇用期間 |
| `ID_shgBsJusho` | 就業場所（住所） |
| `ID_shgBsMyorEki` | 就業場所（最寄り駅） |
| `ID_chgn` | 賃金（a+b+c） |
| `ID_khky` | 基本給（a） |
| `ID_grki` | 学歴 |
| `ID_hynaKiknt` | 必要な経験 |
| `ID_hynaMenkyoSkku` | 必要な免許・資格 |

Job numbers render as `NNNNN-NNNNNNNN` (5 digits, hyphen, 8 digits). The first
five identify the 受理安定所, so the prefix doubles as a coarse region marker.

## Observed behaviour

- A minimal POST with the constants above returns HTTP 200 and roughly 190 KB
  of HTML containing job numbers, so the endpoint is reachable without a
  browser session, a cookie jar or a CSRF token.
- **Job-number prefixes are not work locations.** The leading five digits of
  `NNNNN-NNNNNNNN` identify the 受理安定所 — the office that accepted the
  posting — so a Tokyo-filtered result set legitimately contains numbers
  beginning `01` (Hokkaido) or `04` (Miyagi). Do not infer location from the
  number; read `ID_shgBsJusho` on the detail page instead.
- The prefecture control echoes no `<option ... selected>` back into the
  response even when the filter is applied, so the response cannot be used to
  confirm which location was searched. Confirm by hit count instead.

## Prior art

- [`JO3QMA/Hellowork_scraper`](https://github.com/JO3QMA/Hellowork_scraper) (MIT)
  — Ruby, last updated 2024-09. Source of the parameter vocabulary and the
  detail-page id map, and of the Librahack note on rate limiting.
