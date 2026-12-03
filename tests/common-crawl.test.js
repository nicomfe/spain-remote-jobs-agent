import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  boardsFromIndex,
  loadCcCatalog,
  loadCcIndex,
} from "../lib/common-crawl.js";
import {
  PUBLIC_FIELDS,
  keepAfterCrawl,
  startupGate,
} from "../lib/directory.js";
import { HEADCOUNT_CAP, headcountEvidence, parseHeadcount } from "../lib/headcount.js";
import {
  discoverCc,
  fetchLiveIndex,
  parseArgs,
  writeDirectory,
  writeJobs,
} from "../scripts/discover-cc.mjs";

process.env.ATS_MIN_INTERVAL_MS = "0";
process.env.ATS_LOG_LEVEL = "error";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixtureDir = join(root, "tests/fixtures/cc");
const now = new Date("2026-11-24T12:00:00.000Z");
const lastCrawl = "2026-11-24T12:00:00.000Z";

const cabify = {
  name: "Cabify",
  domain: "cabify.com",
  ats: "greenhouse",
  board: "cabify",
  hq_country: "ES",
  via: "hand",
  startup_gate: { evidence: "hand" },
};

const struckHand = {
  name: "Struck CC",
  domain: "struck-cc.example",
  ats: "greenhouse",
  board: "struck-cc",
  hq_country: "US",
  via: "hand",
  startup_gate: { evidence: "hand" },
  recheck: "no",
};

function contactKeys(value, path = "") {
  const found = [];
  if (Array.isArray(value)) {
    value.forEach((entry, index) => found.push(...contactKeys(entry, `${path}[${index}]`)));
    return found;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      if (/contact|email|recruiter|hiring_manager/i.test(key)) found.push(path ? `${path}.${key}` : key);
      found.push(...contactKeys(nested, path ? `${path}.${key}` : key));
    }
  }
  return found;
}

async function runDiscovery(seed = [cabify, struckHand]) {
  return discoverCc({
    hits: loadCcIndex(join(fixtureDir, "index.json")),
    catalog: loadCcCatalog(join(fixtureDir, "companies.json")),
    seed,
    now,
    lastCrawl,
    fixtureDir,
  });
}

test("Common Crawl index hits become Greenhouse, Ashby, Lever, or Teamtailor boards", () => {
  const boards = boardsFromIndex(loadCcIndex(join(fixtureDir, "index.json")));
  const kinds = new Set(boards.map((board) => board.ats));
  assert.deepEqual([...kinds].sort(), ["ashby", "greenhouse", "lever", "teamtailor"]);
  assert.equal(boards.some((board) => board.ats === "workable"), false);
  assert.equal(boards.filter((board) => board.board === "smallco").length, 1);
});

test("JSON-LD and prose yield a known headcount; a range under the cap yields its maximum", () => {
  assert.equal(parseHeadcount(readFileSync(join(fixtureDir, "about-smallco.html"), "utf8")), 80);
  assert.equal(parseHeadcount("A team of 40 building the product."), 40);
  assert.equal(parseHeadcount("We're a growing team. Come join us."), null);
  assert.equal(
    parseHeadcount('<script type="application/ld+json">{"numberOfEmployees":{"minValue":51,"maxValue":200}}</script>'),
    200,
  );
  assert.deepEqual(
    headcountEvidence("https://smallco.example/about", "80 employees"),
    { evidence: "headcount", url: "https://smallco.example/about", headcount: 80 },
  );
  assert.equal(HEADCOUNT_CAP, 200);
  assert.equal(
    startupGate({ startup_gate: { evidence: "headcount", url: "https://huge-co.example/about", headcount: 5000 } }),
    null,
  );
  assert.equal(
    startupGate({ startup_gate: { evidence: "headcount", url: "https://smallco.example/about", headcount: 200 } })?.headcount,
    200,
  );
});

test("a board found via Common Crawl joins when headcount is known and under the cap and a role qualifies", async () => {
  const { directory, roles } = await runDiscovery();
  const record = directory.find((company) => company.name === "Small Co");
  assert.ok(record, "Small Co should be on the directory");
  assert.equal(record.via, "headcount");
  assert.deepEqual(record.startup_gate, {
    evidence: "headcount",
    url: "https://smallco.example/about",
    headcount: 80,
  });
  assert.ok(record.open_role_count >= 1);
  assert.ok(roles.some((role) => role.board === "smallco"));
  assert.ok(directory.find((company) => company.ats === "ashby" && company.board === "ashby-start"));
  assert.ok(directory.find((company) => company.ats === "lever" && company.board === "lever-start"));
  assert.ok(directory.find((company) => company.ats === "teamtailor" && company.board === "smalltt.teamtailor.com"));
});

test("unknown headcount stays out; a count over the cap stays out", async () => {
  const { directory, crawled } = await runDiscovery();
  const names = directory.map((company) => company.name);
  assert.equal(names.includes("Unknown Size"), false);
  assert.equal(names.includes("Huge Co"), false);
  assert.equal(crawled.some((company) => company.board === "unknown-size"), false);
  assert.equal(crawled.some((company) => company.board === "huge-co"), false);
});

test("a startup with no qualifying role for a few weeks drops off the directory", async () => {
  const { directory } = await runDiscovery();
  assert.equal(directory.some((company) => company.name === "Quiet CC"), false);
  assert.equal(
    keepAfterCrawl(
      {
        via: "headcount",
        startup_gate: { evidence: "headcount", url: "https://quiet-cc.example/about", headcount: 90 },
      },
      0,
      now,
    ),
    false,
  );
});

test("a company marked via hand stays", async () => {
  const { directory } = await runDiscovery();
  const hand = directory.find((company) => company.name === "Cabify");
  assert.ok(hand);
  assert.equal(hand.via, "hand");
  assert.deepEqual(hand.startup_gate, { evidence: "hand" });
});

test("the run writes the same directory and leaves a recheck of no off", async () => {
  const { directory, roles, crawled } = await runDiscovery();
  const out = mkdtempSync(join(tmpdir(), "cc-discover-"));
  writeJobs(roles, join(out, "jobs.json"));
  writeDirectory(directory, join(out, "directory.json"));
  const writtenDirectory = JSON.parse(readFileSync(join(out, "directory.json"), "utf8"));
  const writtenJobs = JSON.parse(readFileSync(join(out, "jobs.json"), "utf8"));

  const small = writtenDirectory.find((company) => company.name === "Small Co");
  const hand = writtenDirectory.find((company) => company.name === "Cabify");
  assert.ok(small);
  assert.ok(hand);
  assert.deepEqual(Object.keys(small).sort(), Object.keys(hand).sort());
  for (const field of PUBLIC_FIELDS) {
    assert.ok(Object.hasOwn(small, field), `missing ${field}`);
  }
  assert.equal(writtenDirectory.some((company) => company.domain === "struck-cc.example"), false);
  assert.equal(crawled.some((company) => company.board === "struck-cc"), false);
  assert.deepEqual(contactKeys(writtenDirectory), []);
  assert.deepEqual(contactKeys(writtenJobs), []);
});

test("fixture discovery does not use the network", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("network disabled in tests");
  };
  try {
    await runDiscovery();
  } finally {
    globalThis.fetch = previous;
  }
});

test("discover-cc requires --live or --fixture-dir", () => {
  assert.throws(() => parseArgs([]), /live or --fixture-dir/);
  const args = parseArgs(["--fixture-dir", "tests/fixtures/cc"]);
  assert.equal(args.fixtureDir, "tests/fixtures/cc");
  assert.equal(args.live, false);
});

const CC_HOSTS = [
  "boards.greenhouse.io/*",
  "job-boards.greenhouse.io/*",
  "jobs.ashbyhq.com/*",
  "jobs.lever.co/*",
  "jobs.eu.lever.co/*",
  "*.teamtailor.com/*",
];

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function textResponse(body, status = 200) {
  return new Response(body, { status, headers: { "content-type": "text/plain" } });
}

test("showNumPages of 3 requests pages 0, 1, and 2 and merges their hits", async () => {
  const calls = [];
  const hits = await fetchLiveIndex({
    sleep: async () => {},
    fetch: async (url, init) => {
      const href = String(url);
      calls.push({ href, init });
      if (href.endsWith("/collinfo.json")) return jsonResponse([{ "cdx-api": "https://index.example/cdx" }]);
      const parsed = new URL(href);
      assert.equal(init?.headers?.["User-Agent"]?.includes("spain-remote-jobs-agent-cc"), true);
      assert.equal(parsed.searchParams.get("fl"), "url,urlkey");
      assert.equal(parsed.searchParams.get("filter"), "status:200");
      assert.equal(parsed.searchParams.get("output"), "json");
      assert.equal(parsed.searchParams.has("limit"), false);
      const host = parsed.searchParams.get("url");
      if (parsed.searchParams.get("showNumPages") === "true") {
        assert.equal(parsed.searchParams.has("page"), false);
        return jsonResponse({ pages: host === CC_HOSTS[0] ? 3 : 1 });
      }
      const page = parsed.searchParams.get("page");
      assert.ok(page != null);
      return textResponse(`${JSON.stringify({ url: `https://boards.example/${host}/page-${page}`, urlkey: `${host}-${page}` })}\n`);
    },
  });
  const firstHostCalls = calls.filter((call) => {
    if (call.href.endsWith("/collinfo.json")) return false;
    return new URL(call.href).searchParams.get("url") === CC_HOSTS[0];
  });
  const pages = firstHostCalls
    .map((call) => new URL(call.href).searchParams.get("page"))
    .filter((page) => page != null);
  assert.deepEqual(pages, ["0", "1", "2"]);
  const merged = hits.filter((hit) => String(hit.url).startsWith(`https://boards.example/${CC_HOSTS[0]}/`));
  assert.deepEqual(
    merged.map((hit) => hit.url),
    [0, 1, 2].map((page) => `https://boards.example/${CC_HOSTS[0]}/page-${page}`),
  );
  assert.equal(hits.length, 3 + 5);
});

test("a host returning 404 yields zero hits and the other hosts still run", async () => {
  const requested = [];
  const hits = await fetchLiveIndex({
    sleep: async () => {},
    fetch: async (url) => {
      const href = String(url);
      if (href.endsWith("/collinfo.json")) return jsonResponse([{ "cdx-api": "https://index.example/cdx" }]);
      const parsed = new URL(href);
      const host = parsed.searchParams.get("url");
      requested.push(host);
      if (host === "jobs.ashbyhq.com/*") return textResponse("no captures", 404);
      if (parsed.searchParams.get("showNumPages") === "true") return jsonResponse({ pages: 1 });
      return textResponse(`${JSON.stringify({ url: `https://boards.example/${host}/only`, urlkey: host })}\n`);
    },
  });
  assert.equal(hits.some((hit) => String(hit.url).includes("ashbyhq")), false);
  assert.equal(hits.length, 5);
  assert.ok(requested.includes("jobs.ashbyhq.com/*"));
  assert.ok(requested.includes("boards.greenhouse.io/*"));
  assert.ok(requested.includes("*.teamtailor.com/*"));
});

test("a host returning 504 three times is skipped with a warning and other hosts are returned", async () => {
  const warnings = [];
  const sleeps = [];
  const attempts = new Map();
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(" "));
  try {
    const hits = await fetchLiveIndex({
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetch: async (url) => {
        const href = String(url);
        if (href.endsWith("/collinfo.json")) return jsonResponse([{ "cdx-api": "https://index.example/cdx" }]);
        const parsed = new URL(href);
        const host = parsed.searchParams.get("url");
        attempts.set(host, (attempts.get(host) ?? 0) + 1);
        if (host === "boards.greenhouse.io/*") return textResponse("unavailable", 504);
        if (parsed.searchParams.get("showNumPages") === "true") return jsonResponse({ pages: 1 });
        return textResponse(`${JSON.stringify({ url: `https://boards.example/${host}/only`, urlkey: host })}\n`);
      },
    });
    assert.equal(attempts.get("boards.greenhouse.io/*"), 3);
    assert.deepEqual(sleeps, [4000, 8000]);
    assert.ok(warnings.some((line) => line.includes("for boards.greenhouse.io/*:") && line.includes("504")));
    assert.equal(hits.some((hit) => String(hit.url).startsWith("https://boards.example/boards.greenhouse.io/")), false);
    assert.equal(hits.length, 5);
  } finally {
    console.warn = originalWarn;
  }
});

test("index fetch throws when every host query fails", async () => {
  await assert.rejects(
    () => fetchLiveIndex({
      sleep: async () => {},
      fetch: async (url) => {
        const href = String(url);
        if (href.endsWith("/collinfo.json")) return jsonResponse([{ "cdx-api": "https://index.example/cdx" }]);
        return textResponse("down", 503);
      },
    }),
    /Common Crawl index fetch failed/,
  );
});

test("an HTML error body on one page does not throw a JSON parse error", async () => {
  const hits = await fetchLiveIndex({
    sleep: async () => {},
    fetch: async (url) => {
      const href = String(url);
      if (href.endsWith("/collinfo.json")) return jsonResponse([{ "cdx-api": "https://index.example/cdx" }]);
      const parsed = new URL(href);
      const host = parsed.searchParams.get("url");
      if (parsed.searchParams.get("showNumPages") === "true") return jsonResponse({ pages: host === CC_HOSTS[0] ? 2 : 1 });
      const page = parsed.searchParams.get("page");
      if (host === CC_HOSTS[0] && page === "0") {
        return textResponse("<html><body>Bad gateway</body></html>", 200);
      }
      return textResponse(`${JSON.stringify({ url: `https://boards.example/${host}/page-${page}`, urlkey: host })}\n`);
    },
  });
  assert.ok(hits.some((hit) => hit.url === `https://boards.example/${CC_HOSTS[0]}/page-1`));
  assert.equal(hits.some((hit) => hit.url === `https://boards.example/${CC_HOSTS[0]}/page-0`), false);
});

test("a lower bound never proves the headcount cap", () => {
  for (const phrase of [
    "over 300 employees",
    "over 100 employees",
    "more than 150 employees",
    "100+ employees",
    "700+ employees",
    "1,800+ employees",
    "upwards of 40 employees",
    "at least 10 employees",
  ]) {
    assert.equal(parseHeadcount(phrase), null, phrase);
  }
});

test("a range whose maximum is over 200 stays unknown", () => {
  assert.equal(parseHeadcount("50-1000 employees"), null);
  assert.equal(parseHeadcount("201-500 employees"), null);
});

test("a range under the cap yields its maximum", () => {
  assert.equal(parseHeadcount("11-50 employees"), 50);
  assert.equal(parseHeadcount("11–50 employees"), 50);
  assert.equal(parseHeadcount("11 to 50 employees"), 50);
  assert.equal(parseHeadcount("between 11 and 50 employees"), 50);
  assert.equal(parseHeadcount("50-200 employees"), 200);
  assert.deepEqual(headcountEvidence("https://range.example/about", "50-200 employees"), {
    evidence: "headcount",
    url: "https://range.example/about",
    headcount: 200,
  });
});

test("JSON-LD maxValue under the cap is the headcount and an open or oversized range is not", () => {
  assert.equal(
    parseHeadcount('<script type="application/ld+json">{"numberOfEmployees":{"minValue":11,"maxValue":50}}</script>'),
    50,
  );
  assert.equal(
    parseHeadcount('<script type="application/ld+json">{"numberOfEmployees":{"minValue":200,"maxValue":500,"value":40}}</script>'),
    null,
  );
  assert.equal(
    parseHeadcount('<script type="application/ld+json">{"numberOfEmployees":{"minValue":501}}</script>'),
    null,
  );
  assert.equal(
    parseHeadcount('<script type="application/ld+json">{"numberOfEmployees":{"minValue":11,"maxValue":50,"value":12}}</script>'),
    50,
  );
});

test("approximations stay accepted", () => {
  assert.equal(parseHeadcount("~170 employees"), 170);
  assert.equal(parseHeadcount("about 150 employees"), 150);
  assert.equal(parseHeadcount("around 80 people"), 80);
  assert.equal(parseHeadcount("team of 40"), 40);
  assert.equal(parseHeadcount("we are 25 people"), 25);
});

test("thousands separators are read in full and stay over the cap", () => {
  assert.equal(parseHeadcount("1,200 employees"), 1200);
  assert.equal(parseHeadcount("1.200 employees"), 1200);
  assert.equal(parseHeadcount("21,800 employees"), 21800);
  assert.equal(headcountEvidence("https://big.example/about", "1,200 employees"), null);
});
