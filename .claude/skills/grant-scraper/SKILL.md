---
name: grant-scrape
description: >
  Finds grants, fellowships and funding calls you are actually eligible for, via
  installed portal CLIs under `.agents/skills/*-grants/` plus WebSearch. Filters on
  hard eligibility BEFORE reading anything, because age caps, residency and
  affiliation rules disqualify most programmes outright. Triggers on: find grants,
  grant search, funding, fellowship, 助成金, 公募, 研究費, scholarship, /grant-scrape
allowed-tools: Read, Write, Edit, Glob, Grep, Bash(bun --version), Bash(bun run .agents/skills/*/cli/src/cli.ts *), WebFetch, WebSearch, Agent, AskUserQuestion
---

# Grant Scraper

Sibling of `job-scraper`, same discovery pattern, different decision procedure.

A job search filters on **fit** — you can apply to anything and be rejected on
merit. A grant search filters on **eligibility** — most programmes will not read
your application at all, because of your age, where you live, or whether an
institution rather than a person must be the applicant. Those are walls, not
preferences, and checking them is nearly free.

So this skill spends its first pass killing options, not ranking them.

## Invocation

- "Find grants"
- "何か応募できる助成金ある？"
- "/grant-scrape"

Optional arguments: a term to bias toward (`/grant-scrape <your field>`),
or `--deadline-within 90d`.

---

## Step 1 — Load the eligibility facts

Read `grant-queries.md` in this directory. It holds the applicant's **hard
facts**: date of birth, nationality, residency, affiliation and status, plus the
fields they can credibly write in.

Compute, do not assume:

- **Age at each programme's own reference date.** Age caps are almost never "as
  of today" — they are "as of April 1 of the fiscal year", "at the deadline", or
  "at the start of the award". A programme can be open to someone who is over
  the cap today and closed to someone who is under it. Do the arithmetic per
  programme against the date that programme names.
- **Whether the applicant or their institution is the legal applicant.** National
  research-funding schemes commonly require an institution to submit on the
  researcher's behalf, often through a government portal the individual cannot
  access. An unaffiliated or junior applicant cannot apply at all. That is a
  wall, and it is rarely stated on the page that advertises the call.
- **Whether a supervisor's endorsement is required**, and whether the applicant
  is in a position to get one before the deadline.

## Step 2 — Discover installed grant portals

Read every `SKILL.md` under `.agents/skills/*-grants/SKILL.md` and use each
portal's **own documented CLI interface** — do not guess flags. This mirrors
`job-scraper`, so a portal added later is picked up with no edit here.

Honour `enabled: false` in a portal's frontmatter; record skipped portals for the
summary.

When no portal CLI covers a source, fall back to `WebSearch` + `WebFetch` against
the source list in `grant-queries.md`.

## Step 3 — Read the eligibility page, not the front page

**This is the step that saves the most time, and it is the one most often
skipped.**

A programme's landing page says who it is for in inviting language. The binding
constraints live on a separate `eligibility` / `応募資格` / FAQ page, and they
routinely contradict the invitation.

Worked example, checked 2026-08-25 — NLnet NGI Zero:

| page | says |
|---|---|
| guide for applicants | "A third party can be an organisation or **an individual**" |
| eligibility page | "inhabitants of the EU and countries associated to Horizon Europe **are given priority**" |
| eligibility page | non-EU proposals eligible only if "of **exceptional quality**" and the proposer holds "**unique technical expertise**" |
| FAQ | a European dimension is met by "involving European contributors **in a majority of the work**" |

Read only the first row and an unaffiliated applicant outside the region looks
eligible. Read all four and the programme is, for them, effectively closed — the
suggested way to satisfy the condition ("contributors in a majority of the work")
is not something a solo applicant can satisfy at all.

Note the shape rather than this particular fund: **the invitation and the
constraint live on different pages, and the constraint is usually a clause
attached to an otherwise welcoming sentence.** Thirty minutes of reading removed
a candidate here that would otherwise have consumed days of writing.

So for every candidate that survives Step 1, **fetch the eligibility page and the
FAQ before anything else**, and record the verbatim sentence that decides it.

## Step 4 — Score the survivors

Only now does ranking happen. Three axes, in this order:

1. **Deadline feasibility.** Days remaining, against an honest estimate of the
   writing effort. A programme whose deadline has passed is not a candidate no
   matter how good the fit; one closing in ten days that needs a supervisor's
   signature usually is not either. Record the next opening date instead — a
   recurring annual call missed this year is a diary entry, not a dead end.
2. **Award ÷ effort.** A ¥300,000 grant behind a twenty-page application and a
   budget annex is worse than a ¥1,000,000 one behind three pages. State both
   numbers; do not rank on the award alone.
3. **Fit.** What the programme funds versus what the applicant can honestly
   claim. Be strict here: a proposal that stretches to fit wastes the slot and
   the reviewer's goodwill.

Flag separately any programme where applying would **disclose unpublished work**
— several require a public final presentation, and some publish the proposal.
Where the applicant's field establishes priority through a timestamped public
record, the cost has a specific remedy and an expiry date: publish first, and the
disclosure becomes free. That makes it a question of sequence rather than of
choice. Either way, surface it as its own line; do not let it be traded away
inside a fit score.

## Step 5 — Write the findings

Append to `documents/grants/found-YYYY-MM-DD.md`, deduplicating against previous
runs by programme name plus fiscal year.

Per entry:

```markdown
### <programme name> — <organisation>
- **Verdict:** eligible | ineligible | eligible-next-round
- **Decided by:** "<the verbatim sentence from the eligibility page>"  <source URL>
- **Deadline:** YYYY-MM-DD  (<N> days) | next opens ~YYYY-MM
- **Award:** <amount>   **Effort:** <pages / annexes / endorsements needed>
- **Applicant:** individual | institution-mediated
- **Discloses unpublished work:** yes/no
- **Note:** <one line — why it does or does not survive>
```

An `ineligible` entry is kept, not dropped. The point is that the next run does
not re-investigate it, and that a rule which changes (an age cap the applicant
ages out of, a fund that opens a new call) is visible as a change.

## Step 6 — Report

Lead with the **shortest actionable list**: eligible, deadline reachable, ordered
by award ÷ effort. Then the diary entries (`eligible-next-round`, with the date to
act). Then a one-line tally of what was excluded and by which rule — that line is
what tells the user whether the search was broad enough or the filters too tight.

Do not pad the report with near-misses. A grant search that returns "nothing you
can apply to this quarter, here is the one to prepare for in November" is a
successful run.

---

## Adding a portal CLI

Same contract as `job-scraper`'s portals: a `bun` CLI under
`.agents/skills/<name>-grants/cli/`, a `SKILL.md` documenting its exact flags,
`--format json`, and contract tests. `/add-portal` scaffolds the shape.

Good candidates are aggregators rather than individual foundations, because a
foundation publishes one call a year and an aggregator publishes hundreds.
