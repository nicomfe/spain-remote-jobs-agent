function ashbyApplicationUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "jobs.ashbyhq.com") return url;
  const path = parsed.pathname.replace(/\/+$/, "");
  if (path.endsWith("/application")) return url;
  parsed.pathname = `${path}/application`;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

/** Form URL for a published role. Ashby hosts it at the posting path plus /application. */
export function applicationUrl(job) {
  const stored = typeof job?.apply_url === "string" ? job.apply_url.trim() : "";
  const url = typeof job?.url === "string" ? job.url.trim() : "";
  const candidate = stored || url;
  if (!candidate) return "";
  if (job?.ats === "ashby") return ashbyApplicationUrl(candidate);
  return candidate;
}
