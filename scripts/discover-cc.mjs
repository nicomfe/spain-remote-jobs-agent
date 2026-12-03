// Discovery: Common Crawl boards of Greenhouse, Ashby, Lever, or Teamtailor
// join the public directory when headcount is known and under the cap and a
// role qualifies. Startup gate, recheck, and exclusion stay in
// lib/directory.js. Adapters stay generic.
//
//     node scripts/discover-cc.mjs --fixture-dir tests/fixtures/cc
//     node scripts/discover-cc.mjs --live --catalog path/to/cc-companies.json
//
// Default tests stub fetch (or pass --fixture-dir). --live is the only path
// that talks to the network. There is no paid people API.

import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  boardsFromIndex,
  catalogBoard,
  indexCatalog,
  loadCcCatalog,
  loadCcIndex,
  toCcSeed,
  urlFromHit,
} from "../lib/common-crawl.js";
import { companiesToCrawl, publishDirectory, startupGate } from "../lib/directory.js";
import { parseHeadcount } from "../lib/headcount.js";
import { mergeSeeds } from "../lib/yc.js";
import {
  companiesWithFixtures,
  crawlBoards,
  DEFAULT_DIRECTORY,
  DEFAULT_OUT,
  DEFAULT_SEED,
  installFixtureFetch,
  loadFixturePayloads,
  loadSeed,
  writeDirectory,
  writeJobs,
} from "./crawl.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CC_COLLINFO = "https://index.commoncrawl.org/collinfo.json";
const CC_HOST_QUERIES = [
  "boards.greenhouse.io/*",
  "job-boards.greenhouse.io/*",
  "jobs.ashbyhq.com/*",
  "jobs.lever.co/*",
  "jobs.eu.lever.co/*",
  "*.teamtailor.com/*",
];
const UA = "spain-remote-jobs-agent-cc/1 (+https://spain-remote-agent.nicofetter.com; finds ATS boards)";

export { writeDirectory, writeJobs };

function boardKey(company) {
  return `${company.ats}:${String(company.board).toLowerCase()}`;
}

export function parseArgs(argv) {
  const args = {
    live: false,
    fixtureDir: null,
    catalog: null,
    index: null,
    out: DEFAULT_OUT,
    directoryOut: DEFAULT_DIRECTORY,
    seed: DEFAULT_SEED,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) throw new Error(`missing value for ${token}`);
      i += 1;
      return value;
    };
    if (token === "--live") args.live = true;
    else if (token === "--fixture-dir") args.fixtureDir = next();
    else if (token === "--catalog") args.catalog = next();
    else if (token === "--index") args.index = next();
    else if (token === "--out") args.out = next();
    else if (token === "--directory-out") args.directoryOut = next();
    else if (token === "--seed") args.seed = next();
    else throw new Error(`unknown argument: ${token}`);
  }
  if (args.live === Boolean(args.fixtureDir)) {
    throw new Error("pass exactly one of --live or --fixture-dir");
  }
  return args;
}

function resolvePath(value, root) {
  return isAbsolute(value) ? value : join(root, value);
}

export async function loadIndex(args, root = ROOT) {
  if (args.index) return loadCcIndex(args.index, root);
  if (args.fixtureDir) {
    return loadCcIndex(join(resolvePath(args.fixtureDir, root), "index.json"));
  }
  return fetchLiveIndex();
}

export async function loadCatalog(args, root = ROOT) {
  if (args.catalog) return loadCcCatalog(args.catalog, root);
  if (args.fixtureDir) {
    const file = join(resolvePath(args.fixtureDir, root), "companies.json");
    if (existsSync(file)) return loadCcCatalog(file);
  }
  return [];
}

const INDEX_ATTEMPTS = 3;
const INDEX_BACKOFF_MS = 4000;

function realSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cdxQuery(cdx, hostQuery, extra) {
  const query = new URL(cdx);
  query.searchParams.set("url", hostQuery);
  query.searchParams.set("output", "json");
  query.searchParams.set("fl", "url,urlkey");
  query.searchParams.set("filter", "status:200");
  for (const [key, value] of Object.entries(extra)) query.searchParams.set(key, value);
  return query;
}

function warnIndexHost(hostQuery, status) {
  console.warn(`Common Crawl index fetch failed for ${hostQuery}: ${status}`);
}

function pagesFromText(text) {
  const trimmed = text.trim();
  const source = trimmed.startsWith("{")
    ? trimmed
    : text.split("\n").map((line) => line.trim()).find((line) => line.startsWith("{"));
  if (!source) return null;
  try {
    const body = JSON.parse(source);
    if (Number.isInteger(body?.pages) && body.pages > 0) return { pages: body.pages };
  } catch {
    return null;
  }
  return null;
}

function hitsFromText(text) {
  const hits = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("{")) continue;
    try {
      hits.push(JSON.parse(line));
    } catch {
      return null;
    }
  }
  return hits.length > 0 ? { hits } : null;
}

async function fetchCdxRequest(url, hostQuery, fetch, sleep, parse) {
  let backoff = INDEX_BACKOFF_MS;
  let status = 0;
  for (let attempt = 1; attempt <= INDEX_ATTEMPTS; attempt += 1) {
    const response = await fetch(url, { headers: { "User-Agent": UA } });
    status = response.status;
    if (status === 404) return { empty: true };
    const retryableStatus = status === 429 || status >= 500;
    if (retryableStatus || !response.ok) {
      if (retryableStatus && attempt < INDEX_ATTEMPTS) {
        await sleep(backoff);
        backoff *= 2;
        continue;
      }
      warnIndexHost(hostQuery, status);
      return { failed: true, status };
    }
    const parsed = parse(await response.text());
    if (parsed != null) return parsed;
    if (attempt < INDEX_ATTEMPTS) {
      await sleep(backoff);
      backoff *= 2;
      continue;
    }
    warnIndexHost(hostQuery, status);
    return { failed: true, status };
  }
  warnIndexHost(hostQuery, status);
  return { failed: true, status };
}

export async function fetchLiveIndex({ fetch = globalThis.fetch, sleep = realSleep } = {}) {
  const response = await fetch(CC_COLLINFO, { headers: { "User-Agent": UA } });
  if (!response.ok) throw new Error(`Common Crawl collinfo fetch failed: ${response.status}`);
  const collections = await response.json();
  const cdx = collections[0]?.["cdx-api"] || collections[0]?.cdx_api;
  if (!cdx) throw new Error("Common Crawl collinfo had no cdx-api");
  const hits = [];
  let succeeded = 0;
  for (const hostQuery of CC_HOST_QUERIES) {
    const counted = await fetchCdxRequest(
      cdxQuery(cdx, hostQuery, { showNumPages: "true" }),
      hostQuery,
      fetch,
      sleep,
      pagesFromText,
    );
    if (counted.empty) {
      succeeded += 1;
      continue;
    }
    if (counted.failed) continue;
    succeeded += 1;
    for (let page = 0; page < counted.pages; page += 1) {
      const result = await fetchCdxRequest(
        cdxQuery(cdx, hostQuery, { page: String(page) }),
        hostQuery,
        fetch,
        sleep,
        hitsFromText,
      );
      if (result.empty || result.failed || !result.hits) continue;
      hits.push(...result.hits);
    }
  }
  if (succeeded === 0) throw new Error("Common Crawl index fetch failed");
  return hits;
}

function headcountFile(fixtureDir, record) {
  if (record?.headcount_file) {
    return isAbsolute(record.headcount_file)
      ? record.headcount_file
      : join(fixtureDir, record.headcount_file);
  }
  const board = catalogBoard(record)?.board;
  if (!board) return null;
  const named = join(fixtureDir, `about-${board}.html`);
  return existsSync(named) ? named : null;
}

async function readHeadcountPage(record, { fixtureDir, live }) {
  const url = record?.headcount_url;
  if (fixtureDir) {
    const file = headcountFile(fixtureDir, record);
    if (file && existsSync(file)) return { url, text: readFileSync(file, "utf8") };
    return { url, text: "" };
  }
  if (!live) throw new Error("pass exactly one of --live or --fixture-dir");
  if (!url) return { url: "", text: "" };
  const response = await fetch(url, { headers: { "User-Agent": UA } });
  if (!response.ok) return { url, text: "" };
  return { url, text: await response.text() };
}

export async function evidenceForRecord(record, options) {
  const page = await readHeadcountPage(record, options);
  const headcount = parseHeadcount(page.text);
  if (headcount == null || !page.url) return null;
  return startupGate({
    startup_gate: { evidence: "headcount", url: page.url, headcount },
  });
}

export async function discoverCc({
  hits,
  catalog = [],
  seed = [],
  now = new Date(),
  lastCrawl = now.toISOString(),
  fixtureDir = null,
  live = false,
} = {}) {
  const byBoard = indexCatalog(catalog);
  const evidenceByBoard = new Map();
  for (const board of boardsFromIndex(hits)) {
    const record = byBoard.get(boardKey(board));
    if (!record) continue;
    const evidence = await evidenceForRecord(record, { fixtureDir, live });
    if (evidence) evidenceByBoard.set(boardKey(board), evidence);
  }
  const ccCompanies = boardsFromIndex(hits).map((board) => {
    const record = byBoard.get(boardKey(board)) ?? { name: board.board, website: urlFromHit(board) || board.url };
    return toCcSeed(record, board, evidenceByBoard.get(boardKey(board)) ?? null);
  });
  const merged = mergeSeeds(seed, ccCompanies);
  const ccEligible = companiesToCrawl(merged, now).filter((company) => company.via === "headcount");
  const companies = fixtureDir ? companiesWithFixtures(fixtureDir, ccEligible) : ccEligible;
  let restore;
  if (fixtureDir) {
    process.env.ATS_MIN_INTERVAL_MS ??= "0";
    restore = companies.length
      ? installFixtureFetch(loadFixturePayloads(fixtureDir, companies))
      : installFixtureFetch({});
  } else if (!live) {
    throw new Error("pass exactly one of --live or --fixture-dir");
  }
  try {
    const roles = companies.length ? await crawlBoards(companies, lastCrawl) : [];
    const directory = publishDirectory(merged, roles, {
      now,
      lastCrawl,
      crawledBoards: companies,
    });
    return { roles, directory, crawled: companies };
  } finally {
    restore?.();
  }
}

export async function runDiscoverCc(args, root = ROOT) {
  const hits = await loadIndex(args, root);
  const catalog = await loadCatalog(args, root);
  const seed = Array.isArray(args.seed) ? args.seed : loadSeed(isAbsolute(args.seed) ? args.seed : join(root, args.seed));
  const { roles, directory } = await discoverCc({
    hits,
    catalog,
    seed,
    fixtureDir: args.fixtureDir ? resolvePath(args.fixtureDir, root) : null,
    live: args.live,
  });
  writeJobs(roles, isAbsolute(args.out) ? args.out : join(root, args.out));
  writeDirectory(
    directory,
    isAbsolute(args.directoryOut) ? args.directoryOut : join(root, args.directoryOut),
  );
  return { roles, directory };
}

function usage() {
  return `Usage:
  node scripts/discover-cc.mjs --fixture-dir tests/fixtures/cc
  node scripts/discover-cc.mjs --live --catalog path/to/cc-companies.json
`;
}

async function main(argv) {
  try {
    const { roles } = await runDiscoverCc(parseArgs(argv));
    process.stderr.write(`wrote ${roles.length} roles\n`);
  } catch (error) {
    process.stderr.write(`${usage()}${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
