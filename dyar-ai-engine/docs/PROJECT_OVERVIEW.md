# Project overview

DYAR AI Engine is a **standalone** Python system that will read construction documents, recover measurable geometry, produce quantity takeoff drafts, match catalog items, and later estimate with CPU models.

It is **not** the DYAR ERP. It does not integrate with Next.js, Express, Supabase, or Hostinger. FastAPI is a reserved future surface.

## Why isolate it

The ERP already holds identity, RBAC, money, and workflow. The engine must not invent commercial numbers or approve its own quotes. Isolation lets the model stack iterate without touching production deploy paths.

## What Phase 3 delivers

- Installable package `dyar-ai-engine` on Python 3.12
- CLI including `discover`, `sync`, `audit`, `etl`, `finance`, `drawings`
- Vector-first 2D extraction with canonical geometry JSON
- Provenance, Decimal money, and ObservedDecimal presence
- Synthetic fixtures and drawing goldens only
- Architecture for twelve hybrid parts plus 3D hooks (DXF/IFC interfaces)

## What it does not do yet

- Call Google without owner secrets (stops with setup steps)
- Train CatBoost or sklearn models
- Rasterize scanned PDFs with the default (BSD) backend
- Commit or publish real drawing overlays
- Post prices, payments, or journal entries
- Call paid APIs
- Install 3ds Max or other commercial 3D tools
