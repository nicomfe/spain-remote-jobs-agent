# lib/ats

Adapters for the startup job boards the directory crawls: Greenhouse, Lever, Ashby, Teamtailor, and Recruitee.

`presets/spain.js` reads a board out of a careers URL (`boardFromUrl`). `scripts/crawl.mjs` fetches that board with `adapterFor(kind).listJobs`. Spain-employable keep/drop sits outside this folder.

External dependencies: `zod` and `fast-xml-parser`. Polite HTTP settings come from `ATS_MIN_INTERVAL_MS`, `ATS_USER_AGENT`, and `ATS_LOG_LEVEL`.
