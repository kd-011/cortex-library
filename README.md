# Cortex library

Shared skills, personalities, MCP servers, plugins and extensions for Cortex. Every item is one folder, and `index.json` lists them all.

An item never carries anyone's keys, accounts or personal data. Everything here is public and stays in the git history, even after it is removed.

## Add an item

1. Fork this repo and make a folder: `<kind folder>/<id>/`.
2. Add `item.json` and the files for that kind (below).
3. Run `node scripts/build-index.mjs`, then `node scripts/check.mjs`. Node 20 or newer, nothing to install.
4. Commit the folder and `index.json`, and open a pull request. It is reviewed before it is published.

A pull request from a fork is checked by the workflow and checker on `main`, whatever the fork holds, and its files are only read. One that touches an item may change only item folders and `index.json`.

To update an item, raise its `version` and say what changed in `change`. An id never changes.

## Every item

`item.json`:

```json
{
  "format": 1,
  "id": "meeting-notes",
  "name": "Meeting notes",
  "summary": "Turns rough notes into decisions, actions and open questions.",
  "category": "writing",
  "author": "you",
  "version": "1.0.0",
  "change": "First version"
}
```

| Field | Rule |
|---|---|
| `id` | The folder name: 2 to 40 lowercase letters, digits and single hyphens, a letter first. An extension's is 2 to 24 letters and digits |
| `name` | Up to 40 characters |
| `summary` | Up to 140 characters |
| `category` | One lowercase word, hyphens allowed |
| `author` | Up to 60 characters |
| `version` | Three numbers, such as `1.0.3` |
| `change` | What this version changed, up to 200 characters |

Any other field is refused, apart from the ones a kind adds.

## Skill: `skills/<id>/`

```
item.json
files/SKILL.md      required
files/...           anything else the skill reads or runs, as text
```

`SKILL.md` starts with frontmatter. `name` is the id and `description` says when to use it. `license`, `compatibility`, `metadata`, `version`, `argument-hint`, `user-invocable` and `disable-model-invocation` are also allowed.

A library skill may not pre-approve tools (`allowed-tools`), add `hooks`, or run a command as it loads (``!`command` ``).

## Personality: `personalities/<id>/`

```
item.json           adds "samples"
voice.md            the voice, up to 32 KB
```

`samples` holds 1 to 5 `{ "ask": "...", "reply": "..." }` pairs showing how it sounds. Make them up: never paste a real conversation.

## MCP server: `mcp/<id>/`

Only `item.json`. It is a setup recipe: it names each key the server needs and never holds a value.

A server that runs on the person's machine:

```json
"server": {
  "transport": "stdio",
  "runner": "npx",
  "package": "@upstash/context7-mcp",
  "version": "4.9.20",
  "args": [],
  "env": [{ "name": "CONTEXT7_API_KEY", "description": "Where to get it", "secret": true, "required": false }]
}
```

`runner` is `npx` or `uvx`, and `version` is one exact version. Keys never go in `args`.

A remote server:

```json
"server": {
  "transport": "remote",
  "type": "http",
  "url": "https://mcp.example.com/mcp",
  "headers": [{ "header": "x-api-key", "env": "EXAMPLE_KEY" }],
  "env": [{ "name": "EXAMPLE_KEY", "description": "Where to get it", "secret": true, "required": true }]
}
```

`type` is `http` or `sse`. The address is public https with no query, port or key in it.

## Plugin and extension: `plugins/<id>/`, `extensions/<id>/`

Only `item.json`. The code stays in its own public repo, at one exact commit.

```json
"source": { "repo": "https://github.com/owner/name", "commit": "<40 characters>", "path": "plugins/name" },
"adds": ["commands"]
```

`path` is for a plugin that lives in a folder of its repo. An extension is the whole repo, so it has none.

| Kind | `adds` |
|---|---|
| plugin (Claude Code) | `agents`, `bin`, `commands`, `hooks`, `lsp`, `mcp`, `monitors`, `output-styles`, `skills`, `themes`, `workflows` |
| extension (Cortex) | `client`, `mcp`, `migrations`, `server` |

An extension runs inside Cortex with all of its access, and a plugin runs on the person's machine. Say what the code really adds: the reviewer reads it.

## What the checks refuse

- An id that changed or vanished, or content that changed without a higher version.
- Files an item of that kind does not hold, links, submodules, hidden files.
- A file over 512 KB, an item over 2 MB or 200 files, anything that is not UTF-8 text.
- A plugin or extension without a full commit hash, a package without an exact version.
- A key with a value filled in, likely secrets and card numbers, email addresses (use `@example.com`), home paths (use `~/`), private network addresses, invisible characters.

The checks catch the obvious. They do not replace reading your own files before you send them.

## For maintainers

- Read every item before merging, and read the pinned repo of a plugin or extension.
- A fork cannot change the workflow or checker that checks it. It can still add a workflow of its own, so never approve a fork's workflow run. The repo's Actions setting requires that approval from every outside contributor.
- A fork's result is the `fork` job. A change to the checks is tested by the `own` job, which runs on this repo's own branches and `main`.
- Treat any change outside item folders and `index.json` as a code change.
- To withdraw an item, delete its folder and add `"<folder>/<id>"` to `retired.json`. The id cannot be used again.

How it is built: [docs](docs/README.md). Licence: MIT.
