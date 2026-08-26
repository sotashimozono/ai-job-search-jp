# Grant Queries — eligibility facts and source list

<!-- SETUP: replace every [PLACEHOLDER] with your own facts. `/grant-scrape`
     reads this file first and uses §1 to discard programmes you cannot apply
     to before it reads anything else. A wrong value here silently narrows or
     widens the whole search, so fill it in deliberately. -->

Two rules for maintaining this file:

- A fact that decides eligibility must carry **the date it was checked** and the
  **URL it came from**. Funding rules change between cycles; an undated fact is a
  guess wearing a fact's clothes.
- Anything not personally verified is marked **unverified**. An unverified entry
  is a lead to check, never a filter to exclude on.

---

## 1. Hard facts

These are the walls. Most programmes reject on one of them without reading the
proposal, and checking costs seconds.

| field | value |
|---|---|
| Date of birth | `[YOUR_DATE_OF_BIRTH]` <!-- YYYY-MM-DD; age caps are extremely common --> |
| Nationality | `[YOUR_NATIONALITY]` |
| Country of residence | `[YOUR_COUNTRY_OF_RESIDENCE]` <!-- often matters more than nationality --> |
| Career stage | `[YOUR_CAREER_STAGE]` <!-- e.g. student, postdoc, independent, employed --> |
| Affiliation | `[YOUR_AFFILIATION_OR_NONE]` |
| Can an individual apply? | `[individual | institution-mediated | either]` <!-- many public schemes require an institution to submit; if you have no affiliation that is a wall --> |
| Endorsement available? | `[YOUR_ENDORSEMENT_SITUATION]` <!-- supervisor/head-of-department signature, and how long it takes to obtain --> |

### Age, computed per reference date

An age cap is almost never "as of today". It is stated against the programme's
own reference date — the start of a fiscal year, the deadline, or the start of
the award. Precompute the dates that recur in your funding landscape so the
comparison is mechanical rather than re-derived each time:

| reference date | age |
|---|---|
| `[REFERENCE_DATE_1]` | `[AGE]` |
| `[REFERENCE_DATE_2]` | `[AGE]` |

**Record the consequence, not just the numbers.** "A cap of *under N at the start
of the funding year* is passable for one more cycle and closed after that" is the
kind of line that turns a diary entry into a decision.

## 2. What can honestly be claimed

List each distinct body of work separately. **Do not blend them into one
proposal** — different panels judge different things, and a proposal that
straddles two reads as unfocused to both.

**Portfolio A — `[NAME_OF_WORK_STREAM]`**
`[what it is, and what kind of panel would value it]`
`[public or unpublished — see §4]`

**Portfolio B — `[NAME_OF_WORK_STREAM]`**
`[same]`

A useful distinction when placing them: some funds reward a **novel idea**, others
reward **durable, well-run work that others depend on**. These are different
virtues and rarely the same panel. Say which one each portfolio actually has.

## 3. Sources

### Verified — with the sentence that decided it

<!-- Keep the deciding sentence verbatim. A paraphrase loses the qualifier that
     usually does the work. -->

| source | status | the sentence that decides it |
|---|---|---|
| `[PROGRAMME]` (`[URL]`) | `[open | closed | next opens ~YYYY-MM]` | `"[verbatim]"` — checked `[YYYY-MM-DD]` |

### Unverified — leads, not filters

Group by funder type rather than by name; the names change, the types do not.

- **Government / national research agencies** — usually institution-mediated.
  Check that first; if an institution must submit and you have none, the rest of
  the page is irrelevant.
- **Private foundations** — typically an individual may apply, modest awards,
  annual cycles, light applications. The best yield per hour for an unaffiliated
  or junior applicant.
- **Aggregator databases** — one site listing calls from many funders. **These
  are the highest-value targets for a portal CLI**: an individual foundation
  publishes one call a year, an aggregator publishes hundreds.
- **Learned societies / professional bodies** — small travel and young-researcher
  awards, recurring, low effort.
- **Open-source and public-interest funds** — for software or infrastructure
  work. Read their geography clause before anything else; several are restricted
  to a region in ways the front page does not say.

### WebSearch templates

<!-- Adapt to your language and field. Include your own language's terms — most
     national funding is not indexed in English. -->

```
"[GRANT_WORD_IN_YOUR_LANGUAGE]" "[ELIGIBILITY_WORD]" [YOUR_CAREER_STAGE] [YOUR_FIELD]
[YOUR_FIELD] fellowship "[YOUR_CAREER_STAGE]" application deadline [YEAR]
open source funding "individual" apply [YOUR_DOMAIN] [YEAR]
site:[AGGREGATOR_DOMAIN] [YOUR_FIELD] [YEAR]
```

## 4. Disclosure rule

Some programmes require a public presentation, or publish the proposal. If any of
your work is **unpublished and novel**, that is a real cost, not a formality.

State the position explicitly:

- `[which portfolio is unpublished]`
- `[what would establish priority in your field — a preprint, a filing, a
   registration — and whether it exists yet]`

In most research fields priority is established by a **timestamped public
record**, not by secrecy. Once that record exists the disclosure cost falls to
roughly zero. That makes this a question of **sequence, not of choice**: the
blocking condition is usually "not yet published", and it has an expiry date you
control.

Portfolios that are already public carry no such constraint.

## 5. Exclusions — do not re-investigate

Keep ruled-out programmes, with the rule that ruled them out. The point is that
the next run skips them instead of re-reading them, and that a rule which
*changes* — a cap you age out of, a fund that opens a new call — is visible as a
change rather than as a fresh discovery.

| programme | ruled out by | checked |
|---|---|---|
| `[PROGRAMME]` | `[the specific clause, not "not a fit"]` | `[YYYY-MM-DD]` |
