# Project overview

DYAR AI Engine is a **standalone** Python system that will read construction documents, recover measurable geometry, produce quantity takeoff drafts, match catalog items, and later estimate with CPU models.

It is **not** the DYAR ERP. It does not integrate with Next.js, Express, Supabase, or Hostinger. FastAPI is a reserved future surface.

## Why isolate it

The ERP already holds identity, RBAC, money, and workflow. The engine must not invent commercial numbers or approve its own quotes. Isolation lets the model stack iterate without touching production deploy paths.

## What Phase 0B delivers

- Installable package `dyar-ai-engine` on Python 3.12
- Locked dependencies, pytest, Ruff
- CLI (`version`, `doctor`, `status`, `parts`, `fixtures`, `discover`, `sync`, `ingest`)
- Read-only Drive adapter, private manifests, mocked ingest tests
- Provenance and Decimal money primitives
- Replaceable PDF backend (`pypdf` default)
- Synthetic fixtures only
- Privacy gitignores and empty `.env.example`
- Architecture for twelve hybrid parts plus 3D hooks

## What it does not do yet

- Call Google without owner secrets (stops with setup steps)
- Train CatBoost or sklearn models
- OCR real drawings
- Post prices, payments, or journal entries
- Call paid APIs
- Install 3ds Max or other commercial 3D tools
