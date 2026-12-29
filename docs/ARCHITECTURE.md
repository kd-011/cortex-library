---
slug: cortex-library-architecture
name: Cortex library architecture
repo: .
status: active
last_verified: 2026-12-29
---

# Cortex library: how it is built

A git repo of folders plus a few plain Node scripts. There is no server.

## Components

- `lib/libraryItem.mjs`: checks one item, builds and reads the index. Pure: files arrive in memory. Types beside it in `libraryItem.d.mts`. <!-- src: lib/libraryItem.mjs -->
- `scripts/tree.mjs`: reads a checkout off disk without following links. <!-- src: scripts/tree.mjs -->
- `scripts/check.mjs`: every check, including the ones that compare with a base checkout. <!-- src: scripts/check.mjs -->
- `scripts/build-index.mjs`: writes `index.json`. <!-- src: scripts/build-index.mjs -->
- `.github/workflows/checks.yml`: runs the checks on fork pull requests to main, and on every branch pushed to this repo. <!-- src: .github/workflows/checks.yml -->

## Data flow

1. A contributor adds or changes an item folder and rebuilds the index. <!-- src: scripts/build-index.mjs -->
2. For a fork, `pull_request_target` takes the workflow and checker from main. The pull request as it would merge is written out with git, attributes off, and checked with `--submission`. Nothing in it is run. <!-- src: .github/workflows/checks.yml -->
3. For this repo's own branches and main, a push runs their own tests and checker, measured against where the branch left main, or on main against the commit before. <!-- src: .github/workflows/checks.yml -->
4. A reader takes `index.json` through `readIndex`, fetches the files it lists, runs `validateItem` on them and compares the hash. <!-- src: lib/libraryItem.mjs, lib/libraryItem.d.mts -->

`validateItem({ kind, id, files })` takes every file in the folder as `{ path, bytes, link? }` and answers `{ ok, entry }` or `{ ok: false, errors }`. It does not throw. <!-- src: lib/libraryItem.mjs -->

`readIndex` refuses a bad entry of a known kind and leaves out kinds it does not know, so an older reader survives a new kind. <!-- src: lib/libraryItem.mjs -->

## Storage

- Items live in `skills/`, `personalities/`, `mcp/`, `plugins/` and `extensions/`. <!-- src: lib/libraryItem.mjs -->
- `index.json` is generated, sorted by path and holds no timestamp, so a stale one differs. <!-- src: lib/libraryItem.mjs, scripts/check.mjs -->
- An entry's `hash` is sha256 over each file's path, length and bytes in path order. Line endings are fixed to LF so it matches on every machine. <!-- src: lib/libraryItem.mjs, .gitattributes -->
- `access.scope` is `instructions` (skill), `voice` (personality), `machine` (local MCP server, plugin), `remote` (remote MCP server) or `server` (extension), with `runs`, `hosts`, `keys` and `adds`. It is derived from the item, not claimed by its author. A skill's scripts appear in `runs`; its instructions can still ask an agent for more. <!-- src: lib/libraryItem.mjs -->
- `retired.json` lists withdrawn ids. It only grows. <!-- src: scripts/check.mjs, retired.json -->

## Auth

Publishing is a merged pull request. The workflow has read-only permission and uses no secrets. <!-- src: .github/workflows/checks.yml -->

A fork cannot supply the workflow that checks it: there is no `pull_request` trigger. It can add a workflow of its own, which the repo's Actions setting (`all_external_contributors`, not held in the repo) keeps from running until someone approves it. <!-- src: .github/workflows/checks.yml, test/library.test.mjs -->

## External services

GitHub and GitHub Actions. The checks make no network call, so they do not prove that a pinned commit or package exists. <!-- src: .github/workflows/checks.yml, lib/libraryItem.mjs -->

## Unverified

None.
