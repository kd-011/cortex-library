# Cortex library: decisions

One bullet per decision, newest first. Entries are records: supersede, never delete.

- 2026-12-29: A library skill may not carry `allowed-tools`, `hooks` or `!` commands. Why: they run or pre-approve things without the person being asked.
- 2026-12-29: Supersedes the entry below on `pull_request`: a fork is checked under `pull_request_target` by main's workflow and checker, and its files are only written out and read. Why: under `pull_request` GitHub used the fork's own workflow, so it could switch its check off and still show green. The token stays read-only with no credentials kept.
- 2026-12-29: A fork is checked by the base branch's code under `pull_request`, not `pull_request_target`. Why: read-only and no secrets matter more than a tamper-proof tick, and every item is reviewed anyway.
- 2026-12-29: A published id is only removed through `retired.json` and is never reused. Why: a new author could otherwise ship an "update" to everyone who added the old one.
- 2026-12-29: `lib/libraryItem.mjs` takes files in memory and imports only Node's modules. Why: Cortex checks what it downloads with the same file.
- 2026-12-29: One public repo holds every kind, one folder per item. Why: one format, one index, one set of checks.
