---
slug: cortex-library-prd
name: Cortex library PRD
repo: .
status: active
last_verified: 2026-12-29
---

# Cortex library: product requirements

## Purpose

One public place where Cortex users share the things that equip a Cortex: skills, personalities, MCP server recipes, plugins and extensions. Strangers can send items safely, and a Cortex can read them without trusting them.

## Audience

People who run a Cortex and want to add or share an item. They reach it through GitHub, and later from inside Cortex.

## Features

- **[shipped]** Five kinds of item, one folder each, with a documented format. <!-- src: README.md, lib/libraryItem.mjs -->
- **[shipped]** `index.json` lists each item's name, summary, category, author, version, change note, what it can reach or run, and a content hash. <!-- src: lib/libraryItem.mjs, index.json -->
- **[shipped]** Checks refuse changed ids, stale versions, unsafe files, unpinned code, filled-in keys, likely secrets and personal details. <!-- src: lib/libraryItem.mjs, scripts/check.mjs -->
- **[shipped]** Pull requests from forks are checked by main's workflow and checker, with read-only permission, no secrets and none of their code run. <!-- src: .github/workflows/checks.yml -->
- **[shipped]** The check is one file with no dependencies, for Cortex to copy. <!-- src: lib/libraryItem.mjs -->
- **[shipped]** One first item each of skill, personality, MCP server and plugin. The extension example is a test fixture only. <!-- src: index.json, test/samples/extensions/garden/item.json -->

## Non-goals

No payments, ratings, comments or accounts. No libraries for prompts, automations, models, memory, connections, credentials, passwords, wallet or browser. No large starter set.

## Unverified

Browsing, adding and sharing from inside Cortex are not part of this repo, and nothing here confirms they exist yet.
