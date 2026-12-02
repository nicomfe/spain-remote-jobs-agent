const NOT_A_SLUG = new Set(["embed", "api", "v1", "jobs", "job_app", "job_board", "boards", "careers", ""]);
const RECRUITEE_RESERVED = new Set(["www", "app", "api", "docs", "support", "blog", "careers", "careers-analytics"]);
const TEAMTAILOR_RESERVED = new Set(["www", "app", "api", "tt", "support", "docs", "blog", "status", "career", "careers", "go"]);

function cleanSlug(value) {
    if (!value)
        return null;
    const slug = decodeURIComponent(value).trim();
    if (NOT_A_SLUG.has(slug.toLowerCase()) || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug))
        return null;
    return slug;
}

/** Reads a startup board from a hosted careers link. Unrecognised links return null. */
export function boardFromUrl(raw) {
    let url;
    try {
        url = new URL(raw);
    }
    catch {
        return null;
    }
    const host = url.hostname.toLowerCase();
    const segments = url.pathname.split("/").filter((part) => part.length > 0);
    if (/^(?:job-)?boards(?:\.eu)?\.greenhouse\.io$/.test(host)) {
        const slug = segments[0] === "embed" ? cleanSlug(url.searchParams.get("for") ?? undefined) : cleanSlug(segments[0]);
        return slug ? { ats: "greenhouse", board: slug, region: "global" } : null;
    }
    if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
        const slug = cleanSlug(segments[0]);
        return slug ? { ats: "lever", board: slug, region: host === "jobs.eu.lever.co" ? "eu" : "global" } : null;
    }
    if (host === "jobs.ashbyhq.com") {
        const slug = cleanSlug(segments[0]);
        return slug ? { ats: "ashby", board: slug, region: "global" } : null;
    }
    const recruitee = /^([a-z0-9-]+)\.recruitee\.com$/.exec(host);
    if (recruitee && !RECRUITEE_RESERVED.has(recruitee[1])) {
        return { ats: "recruitee", board: recruitee[1], region: "global" };
    }
    const teamtailor = /^([a-z0-9-]+)\.teamtailor\.com$/.exec(host);
    if (teamtailor && !TEAMTAILOR_RESERVED.has(teamtailor[1])) {
        return { ats: "teamtailor", board: host, region: "global" };
    }
    return null;
}
