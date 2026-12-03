# Issue 22 — Common Crawl index pages and headcount bounds

Objective: Discovery reads every CDX page and `parseHeadcount` stops treating bounds and ranges as exact counts.
Branch: `issue-22-cc-index` (worktree `spain-remote-jobs-agent-worktrees/issue-22`, cut from `main` at `bbc24d0`).
Delivery: `ask-on-risk`. Test runner: `npm test` (`node --test`).
Risk: none. Requested parser behavior. `startupGate` unchanged. No data files, no cron.

## Specs

S1. User request, verbatim: Implementar issue #22

S2. CDX index, verbatim from issue #22: For each host query, request `showNumPages=true` first, then fetch every page with `page=0..pages-1`. Drop `limit`. Keep `fl=url,urlkey`, `filter=status:200`, `output=json`.

S3. CDX failures, verbatim: `404` on a query or page means zero captures, not an error. `429` and `5xx`: retry up to 3 times with backoff (start at 4 s). If a host query still fails, log a warning naming the host and status and continue with the other hosts. Throw only when every host query fails, so the cron failure issue still opens. Parse only lines that start with `{`; an HTML error body is a failed page, not a crash. Keep the 6 host queries. `boardsFromIndex` already dedupes boards.

S4. Fetch shape, verbatim: `scripts/discover-cc.mjs`: pagination, retries, per-host failure handling in the live index fetch. Make the fetch injectable (for example `fetchLiveIndex({ fetch })`) so it can be tested without network.

S5. Headcount, verbatim: `parseHeadcount` still returns one number or null: an exact count, or the maximum of a range under the cap. It returns null when the number is: preceded by a lower-bound qualifier: `over`, `more than`, `upwards of`, `at least`; followed by `+` (`700+ employees`). A lower bound never proves the cap, whatever its value: `over 100 employees` and `100+ employees` → null. A range returns its **maximum** when the maximum is 1–200, because the maximum proves the cap: `11-50 employees` → 50, `50-200 employees` → 200. Range forms: `11-50`, `11–50`, `11 to 50`, `between 11 and 50`. A range whose maximum is over 200 → null (`50-1000`, `201-500`). The same rule applies to JSON-LD: a `numberOfEmployees` `QuantitativeValue` with `maxValue` from 1 to 200 returns `maxValue`; otherwise a node with `minValue`/`maxValue` stays null as today. `startupGate` is unchanged: it still receives one number from 1 to 200. Approximations stay accepted: `~170 employees`, `about 150 employees`, `around 80 people`. Numbers with a thousands separator are read in full: `1,200 employees` and `1.200 employees` → 1200, which `startupGate` then rejects as over the cap. The number needs a left boundary, so `21,800` never yields `800`. Apply the same rules to every pattern in `COUNT_PATTERNS`. Update the doc comment on `parseHeadcount` (it says "Ranges stay unknown").

S6. Tests, verbatim: CDX, with a stubbed `fetch`: `showNumPages` returns 3 → pages 0, 1, 2 are requested and their hits are merged. A host returning 404 yields zero hits and the other hosts still run. A host returning 504 three times is skipped with a warning; the run returns the other hosts' hits. All hosts failing throws. An HTML error body on one page does not throw a JSON parse error. Parser, one test per rule: `over 300 employees`, `over 100 employees`, `more than 150 employees`, `100+ employees`, `700+ employees`, `1,800+ employees` → null. `11-50 employees`, `11–50 employees`, `between 11 and 50 employees` → 50; `50-200 employees` → 200, and `headcountEvidence` returns a gate with headcount 200. `50-1000 employees`, `201-500 employees` → null. JSON-LD `{"minValue": 11, "maxValue": 50}` → 50; `{"minValue": 200, "maxValue": 500}` → null; `{"minValue": 501}` → null. `1,200 employees` and `1.200 employees` → 1200, and `headcountEvidence` returns null. `~170 employees` → 170; `team of 40` → 40; `we are 25 people` → 25. "JSON-LD and prose yield a known headcount; a range or missing figure does not" asserts `{"minValue":51,"maxValue":200}` → null. This change reverses that rule from issue #6 on purpose: the assertion becomes → 200 and the test name changes to say a range under the cap yields its maximum. Its other assertions stay unchanged.

S7. Done when, verbatim: `node --test tests/common-crawl.test.js tests/discovery.test.js` passes, and `npm test` passes. A one-off live index fetch (no data written) returns boards whose slugs start after `m` for both Greenhouse and Ashby, and does not throw when one host returns 404. Do not edit `data/jobs.json`, `data/directory.json`, `data/hand.json`, or `data/JOBS.md`. Do not change the daily crawl or the cron schedule.

## Tasks

- T1 | S2 S3 S4 S6 S7 | done | inline writer in the issue-22 worktree. CDX pagination, retries, injectable fetch, tests. Risk: none.
- T2 | S5 S6 S7 | done | Headcount qualifier, range, thousands separator, JSON-LD maxValue, tests. Risk: none.

## Log

L1. 2026-12-03 user: Implementar issue #22

L2. 2026-12-03: Issue #22 read from GitHub. `fetchLiveIndex` in `scripts/discover-cc.mjs` uses `limit=400` and throws on any non-OK page. `parseHeadcount` in `lib/headcount.js` has no left boundary and returns null for every JSON-LD `minValue`/`maxValue`. Existing test name: "JSON-LD and prose yield a known headcount; a range or missing figure does not" expects `{"minValue":51,"maxValue":200}` → null.

L3. 2026-12-03: Implemented S2–S7 in the issue-22 worktree. No commit. `node --test tests/common-crawl.test.js tests/discovery.test.js`: 24 pass, 0 fail. `npm test`: 114 pass, 1 fail — `tests/directory.test.js` "the directory lists a few dozen hand-seeded startups" (`33 !== 11`), pre-existing data vs seed, not these files. Live `fetchLiveIndex` returned 28014 hits; Greenhouse and Ashby both had slugs after m; `boards.greenhouse.io/*` 404s were swallowed.

L4. 2026-12-03: Parent re-ran `node --test tests/common-crawl.test.js tests/discovery.test.js` in the worktree: 24 pass, 0 fail. The same directory assertion fails on `main` (`33 !== 11`) with these files untouched. Data files and cron were not edited. Risk: none.
