import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { findJobs } from "../mcp/index.js";
import {
  crawlBoards,
  installFixtureFetch,
  loadFixturePayloads,
  runCrawl,
  writeJobs,
} from "../scripts/crawl.mjs";

process.env.ATS_MIN_INTERVAL_MS = "0";
process.env.ATS_LOG_LEVEL = "error";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixtureDir = join(root, "tests/fixtures");
const greenhouse = { name: "Cabify", ats: "greenhouse", board: "cabify" };
const ashby = { name: "Acme", ats: "ashby", board: "acme" };

function withFixtures(companies, fn) {
  const restore = installFixtureFetch(loadFixturePayloads(fixtureDir, companies));
  return fn().finally(restore);
}

test("Greenhouse and Ashby boards each produce roles in jobs.json", async () => {
  const roles = await withFixtures([greenhouse, ashby], () => crawlBoards([greenhouse, ashby]));
  const out = join(mkdtempSync(join(tmpdir(), "jobs-")), "jobs.json");
  writeJobs(roles, out);
  const written = JSON.parse(readFileSync(out, "utf8"));

  const fromGreenhouse = written.filter((role) => role.ats === "greenhouse");
  const fromAshby = written.filter((role) => role.ats === "ashby");
  assert.ok(fromGreenhouse.length >= 1, "Greenhouse board produced no roles");
  assert.ok(fromAshby.length >= 1, "Ashby board produced no roles");
  assert.equal(written.length, fromGreenhouse.length + fromAshby.length);
});

test("an Ashby role keeps the posting url and stores the application form", async () => {
  const roles = await withFixtures([ashby], () => crawlBoards([ashby]));
  const role = roles.find((item) => item.id === "ashby:acme:aaaa-1111");
  assert.equal(role.url, "https://jobs.ashbyhq.com/acme/aaaa-1111");
  assert.equal(role.apply_url, "https://jobs.ashbyhq.com/acme/aaaa-1111/application");
});

test("a Greenhouse role still publishes the board url", async () => {
  const roles = await withFixtures([greenhouse], () => crawlBoards([greenhouse]));
  const role = roles.find((item) => item.id === "greenhouse:cabify:1001");
  assert.equal(role.url, "https://job-boards.greenhouse.io/cabify/jobs/1001");
  assert.equal(role.apply_url, role.url);
});

test("each role has a place class from the location classifier", async () => {
  const roles = await withFixtures([greenhouse, ashby], () => crawlBoards([greenhouse, ashby]));
  assert.ok(roles.length > 0);
  for (const role of roles) {
    assert.equal(typeof role.place_class, "string");
    assert.ok(role.place_class.length > 0, `${role.id} missing place class`);
  }
});

test("a requirement that appears only in the posting is stored and find_jobs can match it", async () => {
  const roles = await withFixtures([greenhouse, ashby], () => crawlBoards([greenhouse, ashby]));
  const backend = roles.find((role) => role.id === "greenhouse:cabify:1001");
  assert.equal(backend.description, "We build things.");
  const found = findJobs(roles, { text: "build things" });
  assert.deepEqual(found.jobs.map((job) => job.id), ["greenhouse:cabify:1001"]);
});

test("stated pay on a posting is stored; a posting with none is still written", async () => {
  const roles = await withFixtures([greenhouse, ashby], () => crawlBoards([greenhouse, ashby]));
  const paid = roles.find((role) => role.id === "greenhouse:cabify:1001");
  const unpaid = roles.find((role) => role.id === "greenhouse:cabify:1003");
  assert.deepEqual(paid.stated_pay, { min: 60000, max: 80000, currency: "EUR", period: "year" });
  assert.equal(unpaid.stated_pay, null);
  assert.equal(unpaid.title, "Support Specialist");
});

test("writeJobs writes a markdown catalog beside jobs.json without the posting text", () => {
  const dir = mkdtempSync(join(tmpdir(), "jobs-catalog-"));
  const out = join(dir, "jobs.json");
  const roles = [
    {
      company: "Typeform",
      title: "AI Lead",
      url: "https://example.com/ai",
      eligibility_class: "spain-named",
      stated_pay: { min: 54000, max: 95000, currency: "EUR", period: "year" },
      description: "This posting body must stay out of the catalog.",
    },
    {
      company: "Airalo",
      title: "NOC Engineer",
      url: "https://example.com/noc",
      eligibility_class: "worldwide",
      stated_pay: null,
      description: "Also hidden.",
    },
  ];
  writeJobs(roles, out);

  assert.equal(readFileSync(out, "utf8"), `${JSON.stringify(roles, null, 2)}\n`);
  assert.equal(
    readFileSync(join(dir, "JOBS.md"), "utf8"),
    `# Open roles

Generated from the qualifying roles in \`jobs.json\`. The posting text stays in that file.

2 roles at 2 companies. 1 role states pay.

## Airalo

- [NOC Engineer](https://example.com/noc) · worldwide

## Typeform

- [AI Lead](https://example.com/ai) · spain-named · 54,000–95,000 EUR/yr
`,
  );
});

test("fixture crawl writes jobs.json without the network", async () => {
  const out = join(mkdtempSync(join(tmpdir(), "jobs-")), "jobs.json");
  const roles = await runCrawl({
    live: false,
    fixtureDir,
    out,
    greenhouse: "cabify",
    ashby: "acme",
    names: { greenhouse: "Cabify", ashby: "Acme" },
  });
  assert.ok(roles.some((role) => role.ats === "greenhouse"));
  assert.ok(roles.some((role) => role.ats === "ashby"));
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")), roles);
});
