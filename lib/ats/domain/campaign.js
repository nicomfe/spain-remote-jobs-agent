import { z } from "zod";
/** A startup's job board, as presets/spain.js and scripts/crawl.mjs describe it. */
const nonEmpty = z.string().trim().min(1);
export const AtsKindSchema = z.enum([
    "greenhouse",
    "lever",
    "ashby",
    "recruitee",
    "teamtailor",
]);
export const CompanySchema = z.object({
    name: nonEmpty,
    ats: AtsKindSchema,
    /** Board token or career-site host used by the ATS public API. */
    board: nonEmpty,
    tier: z.enum(["A", "B", "C"]).default("B"),
    tags: z.array(nonEmpty).default([]),
    active: z.boolean().default(true),
    /** Lever and Ashby have EU-hosted instances. */
    region: z.enum(["global", "eu"]).default("global"),
});
