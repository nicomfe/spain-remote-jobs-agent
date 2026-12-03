/**
 * Known headcount from a public page. No people API. The startup gate in
 * lib/directory.js applies the cap of 200; an unknown figure stays out.
 */

import { startupGate } from "./directory.js";

export const HEADCOUNT_CAP = 200;

const LD_JSON = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;

function countValueSource() {
  const token = (name) => String.raw`(?<![0-9.,])(?<${name}>\d{1,3}(?:[.,]\d{3})+|\d{1,4})(?![0-9.,])`;
  return String.raw`(?:(?<lower>over|more\s+than|upwards\s+of|at\s+least)\s+)?(?:between\s+${token("bmin")}\s+and\s+${token("bmax")}|${token("rmin")}\s*(?:[-–—]|\bto\b)\s*${token("rmax")}|${token("single")})(?<plus>\+)?`;
}

const VALUE = countValueSource();
const COUNT_PATTERNS = [
  new RegExp(String.raw`${VALUE}\s+employees\b`, "i"),
  new RegExp(String.raw`\bteam of\s+${VALUE}\b`, "i"),
  new RegExp(String.raw`\bheadcount[:\s]+${VALUE}\b`, "i"),
  new RegExp(String.raw`\b(?:we are|we're)\s+${VALUE}\s+people\b`, "i"),
  new RegExp(String.raw`\b(?:about|around|approximately|approx\.?)\s+${VALUE}\s+people\b`, "i"),
];

function asCount(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

function employeesFromNode(node) {
  if (node == null) return null;
  if (typeof node === "number" || typeof node === "string") return asCount(node);
  if (typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = employeesFromNode(item);
      if (found != null) return found;
    }
    return null;
  }
  if (Object.hasOwn(node, "minValue") || Object.hasOwn(node, "maxValue")) {
    const max = asCount(node.maxValue);
    if (max != null && max >= 1 && max <= HEADCOUNT_CAP) return max;
    return null;
  }
  if (Object.hasOwn(node, "value")) return asCount(node.value);
  return null;
}

function walkJsonLd(node) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = walkJsonLd(item);
      if (found != null) return found;
    }
    return null;
  }
  if (Object.hasOwn(node, "numberOfEmployees")) {
    return employeesFromNode(node.numberOfEmployees);
  }
  if (node["@graph"]) return walkJsonLd(node["@graph"]);
  return null;
}

function fromJsonLd(html) {
  for (const match of html.matchAll(LD_JSON)) {
    try {
      const found = walkJsonLd(JSON.parse(match[1]));
      if (found != null) return found;
    } catch {
      // Unparseable JSON-LD is not a known headcount.
    }
  }
  return null;
}

/** A single known headcount, or null. A range yields its maximum when that maximum is 1–200. A lower bound stays unknown. */
export function parseHeadcount(text) {
  if (typeof text !== "string" || text.trim() === "") return null;
  const fromLd = fromJsonLd(text);
  if (fromLd != null && fromLd >= 1) return fromLd;
  for (const pattern of COUNT_PATTERNS) {
    const match = text.match(pattern);
    if (!match?.groups) continue;
    const { lower, plus, bmax, rmax, single } = match.groups;
    if (lower || plus) return null;
    const ranged = bmax || rmax;
    const raw = ranged || single;
    const digits = raw && /[.,]/.test(raw) ? raw.replace(/[.,]/g, "") : raw;
    const count = Number(digits);
    if (!Number.isInteger(count) || count < 1) continue;
    if (ranged && count > HEADCOUNT_CAP) return null;
    return count;
  }
  return null;
}

/** Gate evidence when the page named a number. Cap and URL checks stay in startupGate. */
export function headcountEvidence(url, text) {
  const headcount = parseHeadcount(text);
  if (headcount == null) return null;
  return startupGate({
    startup_gate: { evidence: "headcount", url, headcount },
  });
}
