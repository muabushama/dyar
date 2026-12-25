# Technical Office implementation report

Branch: `feature/technical-office`  
Worktree: `C:\Minee\Projects\dyar-technical-office`  
Draft PR: https://github.com/muabushama/dyar/pull/11

## Drawings reconciliation

Technical Office uses existing `drawing_requests` and `drawing_revisions`. Migration 011 extends those tables with `project_id`, 2D/3D `drawing_kind`, review fields, and revision counters. Historical CRM rows (`pending` / `in_review` / `issued`, lead-scoped) are preserved. A second `project_drawings` family is not created.

Linked unit / drawing / requirement / BOQ / file rows are checked against the parent project (customer for units; `project_id` for drawings), not FK existence alone.

## Implemented

- Six tabs with real APIs, validation, locking on survey/drawing/BOQ mutations, BOQ clone of approved history, survey attachments, requirement edits.
- CRM handoff `requestSurvey` / `requestDrawing` creates work or fails; it does not ignore the flag.
- Quantity math is independent of money scale (`numeric(18,4)`).
- Hostinger preview cannot write Technical Office data when the runtime URL is the production project.
- TechShell commits list/detail state only when generation + sync epoch + cache identity still match. Dirty drawers skip sync reload. Language is not a load dependency. Mutation echo is not followed by a second manual refresh.
- Effective upload limit is `min(DYAR_FILE_MAX_BYTES, DYAR_FILE_INFRA_MAX_BYTES)`. Unknown bytes are `application/octet-stream` (declared MIME is not trusted). Missing files 404. Failed DB transactions unlink the just-written object.

## Not done / blocked (owner)

- Local PostgreSQL is not installed; isolated `dyar_isolated_test` migrate/tests and browser/idle/SSE acceptance are **NOT VERIFIED**.
- Do not apply 011 to production.
- Hostinger persistent directory is documented only; this PR does not change Hostinger.
- Native CAD preview and AI estimation remain out of scope.
