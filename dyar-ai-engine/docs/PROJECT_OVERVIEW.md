# Project overview

DYAR AI Engine is a **standalone** Python system that will read construction documents, recover measurable geometry, produce quantity takeoff drafts, match catalog items, and later estimate with CPU models.

It is **not** the DYAR ERP. It does not integrate with Next.js, Express, Supabase, or Hostinger. FastAPI is a reserved future surface.

## Why isolate it

The ERP already holds identity, RBAC, money, and workflow. The engine must not invent commercial numbers or approve its own quotes. Isolation lets the model stack iterate without touching production deploy paths.

## What Phase 6 delivers

- Installable package `dyar-ai-engine` on Python 3.12
- CLI including `pricing --synthetic` (counts only; no EGP amounts)
- Private SQLite price book with date-aware lookup and approved overrides
- Deterministic quantity surveying (`dyar-qs-v1`) with traces
- Local interior-design vision on 3D render PDFs (no remote APIs)
- Vector-first 2D extraction with canonical geometry JSON
- Provenance, Decimal money, and ObservedDecimal presence
- Synthetic fixtures and goldens only; confidential price books stay out of git

## What it does not do yet

- Call Google without owner secrets (stops with setup steps)
- Train CatBoost or sklearn models
- Rasterize scanned PDFs with the default (BSD) backend without optional pdfium
- Call cloud vision APIs or upload company documents
- Commit or publish real drawing overlays or render PNGs
- Post prices, payments, or journal entries
- Invent current market prices or commit a confidential price book
- Call paid APIs
- Install 3ds Max or other commercial 3D tools
