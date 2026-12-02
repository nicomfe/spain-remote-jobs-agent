import { AppError } from "../util/errors.js";
import { ashbyAdapter } from "./ashby.js";
import { greenhouseAdapter } from "./greenhouse.js";
import { leverAdapter } from "./lever.js";
import { recruiteeAdapter } from "./recruitee.js";
import { teamtailorAdapter } from "./teamtailor.js";

const ADAPTERS = {
    greenhouse: greenhouseAdapter,
    lever: leverAdapter,
    ashby: ashbyAdapter,
    recruitee: recruiteeAdapter,
    teamtailor: teamtailorAdapter,
};

export function adapterFor(kind) {
    const adapter = ADAPTERS[kind];
    if (!adapter)
        throw new AppError("unknown_ats", `no adapter registered for "${kind}"`);
    return adapter;
}
