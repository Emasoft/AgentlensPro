---
trdd-id: 5662UFCK
title: Resolve gateway model aliases to priced ids from provider docs
column: backburner
status: tasked
created: 2026-12-03T12:33:35+0100
updated: 2026-12-03T12:35:50+0100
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
---

# Resolve gateway model aliases to priced ids from provider docs

## Approval log

- 2026-12-03T12:33:35+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Goal

The review-mod cost box prints 'unpriced call(s) on subq-savant-latest' because the gateway aliases (-latest) have no price entry and neither llmpricing.dev nor the override file maps aliases: llmpricing only lists canonical ids (subquadratic/subq-savant-1.4), and the override file keys canonical ids too.

## Facts (verified 2026-12-03)

- Provider docs https://docs.subq.ai/markdown/using-the-api/models.md: subq-snap-latest -> subq-snap-1.2 (input 0.04, output free); subq-savant-latest -> subq-savant-1.4 (input 0.10, cached input 0.01, output 0.50 per MTok). Deprecated: subq-preview, subq-1p2-medium, subq-snap-1.1, subq-snap-preview.

## Plan

- Alias table lives in pricing-overrides.json under a new 'aliases' map (canonical id per alias), so the owner file stays the one source. - A sync step reads the provider's models page (markdown endpoint) and updates 'aliases'; llmpricing remains the source for canonical-id prices. - lookupRates resolves an alias BEFORE the version-prefix heuristic, and only to an id that exists in the table. - No scraping of arbitrary provider sites: each gateway provider page URL is configured, never guessed.
