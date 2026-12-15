---
trdd-id: 5662UFCK
title: Resolve gateway model aliases to priced ids from provider docs
column: complete
status: archived
created: 2026-12-03T12:33:35+0100
updated: 2026-12-15T20:02:30+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: feature
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-12-03T12:33:35+0100
implementation-commits: [4488f84f, 86b5eb1c]
---

# Resolve gateway model aliases to priced ids from provider docs

## Approval log

- 2026-12-03T12:33:35+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-03T18:27:30+0100 — column → testing. alias table and provider-page sync shipped; real subq page yields subq-snap-latest->subq-snap-1.2 and subq-savant-latest->subq-savant-1.4; full gate re-run pending before release 2.36.0
- 2026-12-15T20:02:30+0100 — COMPLETE by main-agent@agentlenspro. archived as complete (from column testing).

## Goal

The review-mod cost box prints 'unpriced call(s) on subq-savant-latest' because the gateway aliases (-latest) have no price entry and neither llmpricing.dev nor the override file maps aliases: llmpricing only lists canonical ids (subquadratic/subq-savant-1.4), and the override file keys canonical ids too.

## Facts (verified 2026-12-03)

- Provider docs https://docs.subq.ai/markdown/using-the-api/models.md: subq-snap-latest -> subq-snap-1.2 (input 0.04, output free); subq-savant-latest -> subq-savant-1.4 (input 0.10, cached input 0.01, output 0.50 per MTok). Deprecated: subq-preview, subq-1p2-medium, subq-snap-1.1, subq-snap-preview.

## Plan

- SCOPE (narrowed 2026-12-03 after review): the alias->canonical TABLE and the provider-page sync only. Version resolution (resolveLatestAlias in src/shared/pricing.ts, resolveLatest in the review mod) is already delivered by the pricing-latest-alias work and is NOT re-implemented here. - An 'aliases' map in pricing-overrides.json (canonical id per alias) keeps the owner file the one source; the merge step reads it. - The provider page (e.g. https://docs.subq.ai/markdown/using-the-api/models.md) is the only source for aliases; llmpricing.dev remains the source for canonical-id prices (the pricing-sync feed). - An alias resolves only to an id that exists in the rates table; an unknown target is skipped, never guessed. - Provider page URLs are configured, never guessed: no scraping of arbitrary sites. - Why the table and not a heuristic: resolveLatestAlias picks the HIGHEST versioned sibling, right for -latest but unable to express a provider pinning an alias to an older id, nor aliases that do not end -latest. - Order in lookupRates stays exact -> longest prefix -> -latest fallback: the prefix match is the more specific claim and a versioned key must never be overridden by an alias guess.

## Acceptance checklist

- [x] The alias table and provider-page sync are implemented in commits 4488f84f and 86b5eb1c, and both are ancestors of HEAD (checked with git merge-base)
- [x] Both commits shipped in release v2.36.0 (git describe --contains 86b5eb1c gives v2.36.0), so the gate re-run the card waited on happened before that release
- [x] The full unit suite passes on the current HEAD: 4023 passing, 28 pending, 0 failing, 2026-12-15 (reports_dev/release/unit-suite.txt)
