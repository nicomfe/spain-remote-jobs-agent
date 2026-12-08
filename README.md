# Spain remote jobs

## Use the public MCP

The public server is [com.nicofetter/spain-remote-jobs-agent](https://spain-remote-agent.nicofetter.com/mcp). It is read-only: `find_jobs` and `get_startup`. No clone and no API key.

**Standard config** for a client that takes a JSON block:

```json
{
  "mcpServers": {
    "spain-remote-jobs": {
      "type": "http",
      "url": "https://spain-remote-agent.nicofetter.com/mcp"
    }
  }
}
```

#### VS Code

Click one of the buttons below to install directly:

[<img src="https://img.shields.io/badge/VS_Code-VS_Code?style=flat-square&label=Install%20Server&color=0098FF" alt="Install in VS Code">](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522spain-remote-jobs%2522%252C%2522type%2522%253A%2522http%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fspain-remote-agent.nicofetter.com%252Fmcp%2522%257D) [<img alt="Install in VS Code Insiders" src="https://img.shields.io/badge/VS_Code_Insiders-VS_Code_Insiders?style=flat-square&label=Install%20Server&color=24bfa5">](https://insiders.vscode.dev/redirect?url=vscode-insiders%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522spain-remote-jobs%2522%252C%2522type%2522%253A%2522http%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fspain-remote-agent.nicofetter.com%252Fmcp%2522%257D)

Or install via the VS Code CLI:

```bash
code --add-mcp '{"name":"spain-remote-jobs","type":"http","url":"https://spain-remote-agent.nicofetter.com/mcp"}'
```

#### Cursor

[<img src="https://cursor.com/deeplink/mcp-install-dark.svg" alt="Install in Cursor">](https://cursor.com/en/install-mcp?name=Spain%20remote%20jobs&config=eyJ1cmwiOiJodHRwczovL3NwYWluLXJlbW90ZS1hZ2VudC5uaWNvZmV0dGVyLmNvbS9tY3AifQ%3D%3D)

Or go to `Cursor Settings` → `MCP` → `Add new MCP Server` and use the URL `https://spain-remote-agent.nicofetter.com/mcp`.

#### Claude Code

```bash
claude mcp add --transport http spain-remote-jobs https://spain-remote-agent.nicofetter.com/mcp
```

#### Claude Desktop

Open **Settings → Connectors → Add custom connector** and enter `https://spain-remote-agent.nicofetter.com/mcp`. No sign-in. Follow the [custom connector guide](https://claude.com/docs/connectors/custom/add-unlisted).

#### Windsurf

```json
{
  "mcpServers": {
    "spain-remote-jobs": {
      "serverUrl": "https://spain-remote-agent.nicofetter.com/mcp"
    }
  }
}
```

Follow the [Windsurf MCP documentation](https://docs.windsurf.com/windsurf/cascade/mcp).

#### Other clients

Point any streamable HTTP client at `https://spain-remote-agent.nicofetter.com/mcp`.

## Tools

The server exposes two tools. Both read the published Directory. Apply tools are not on this server.

### `find_jobs`

Open Spain-employable roles. Call it with no arguments for the current list, or pass filters:

| Argument | Use |
|----------|-----|
| `role` | Words in the role title. |
| `text` | Words in the title, company, location, or posting text. |
| `eligibility_class` | One of `spain-named`, `eu-eea`, `worldwide`, `contractor`. |
| `min_stated_pay` | Keep postings whose stated pay (max, or min when there is no max) is at least this figure, in the posting's own currency and period. Roles with no stated pay are left out. |

When nothing matches, `empty.filter` names the filter that removed every match.

### `get_startup`

Why one company is on the Directory. Pass `name` (for example Cabify) or `domain` (for example `cabify.com`). The reply is the stored startup-gate evidence: a hand company, a YC batch, or a known headcount under the cap, plus a URL.

The source of truth is the public directory of startups that will employ someone remotely from Spain. This repo publishes that Directory as JSON, crawls the boards of companies already kept, and later hosts a read-only agent surface.

## Who gets on the Directory

Both gates must pass: the company is a startup, and at least one open role is remote and employable from Spain.

The **Startup gate** asks whether the company is a startup. A consultancy, a bank, or a subsidiary fails it. A Hand company, a YC batch, or a known headcount under the **Headcount cap** of 200 is how a company passes, and that reason is stored on the company. An unknown headcount fails the gate. A Hand company does not need a number.

The second gate is a **Qualifying role**: an open role that is **Spain-employable**. The **Eligibility class** on that role is one of `spain-named`, `eu-eea`, `worldwide`, and `contractor`. A bare "Remote", a US-only line, a country list that omits Spain, and an on-site Spain office leave the company off the list.

**Stated pay** is only what a posting states, attached to the job, never a company median. The **posting text** is stored on the role, so a search can match a requirement the title does not name.

## What this repo publishes

| Surface | What it is |
|---------|------------|
| Published Directory | `data/directory.json` and `data/jobs.json` in this repo. [`data/JOBS.md`](data/JOBS.md) lists the same roles. Hiring contacts are kept private. |
| Crawl | A pass over the boards of companies already kept on the Directory. |
| Agent | Find roles, see why a startup is listed, apply only after a yes, at most 3 messages a day, with hiring contacts kept private. Apply is not hosted on the public MCP. |

## Hand companies and recheck

Discovery starts from a **hand list**. Companies kept with `"via": "hand"` stay on the Directory through a stretch with no qualifying role. A **Recheck** is a hand decision that a company leaves: `"no"` for good, or a date to judge it again.

## Where startups are found

**Discovery** looks for companies not yet on the Directory, in order: a hand list, then YC, then Common Crawl boards with a known headcount under a cap. The cap is 200.

**Crawl** is a later pass over the boards of companies already on the Directory. It is not Discovery.

## Repo layout

| Place | Role |
|-------|------|
| `lib/ats/` | Startup ATS adapters (Greenhouse, Ashby, Lever, Teamtailor, Recruitee). Keep/drop of Spain-employable roles sits outside them. |
| `lib/spain-employable.js` | Spain-employable judge: keep a role with an eligibility class and evidence, or drop it. |
| `lib/directory.js` | Startup gate, recheck, exclusion list, and published Directory records. |
| `scripts/crawl.mjs` | Crawl kept Directory boards into `data/jobs.json` (qualifying roles only), refresh `data/JOBS.md`, and refresh `data/directory.json`. |
| `scripts/private_data.sh` | Encrypt contacts, cursors, and headcount notes into the private repo. The local ciphertext checkout is the sibling directory `spain-remote-jobs-agent-data`. `jobs.json` and `directory.json` stay here. |
| `data/` | Published JSON (`directory.json`, `jobs.json`), the generated role list (`JOBS.md`), and the hand seed (`hand.json`, no contacts). |
| `mcp/` | MCP server |
| `skills/` | Agent skill |
| `web/` | Landing page |
| `tests/` | Tests (`npm test` runs `node --test` on fixtures; no network) |

```bash
npm test
npm run crawl -- --hand --live
npm run crawl -- --hand --fixture-dir tests/fixtures
npm run crawl -- --greenhouse <slug> --ashby <slug> --live
npm run crawl -- --greenhouse <slug> --ashby <slug> --fixture-dir tests/fixtures
```
