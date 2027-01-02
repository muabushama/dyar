# External dataset registry (Phase 7B)

Checked 2026-12-28 on this development VM. Zenodo HTTP 403 was not bypassed.

| id | Publisher | License | Commercial | Download this run | Independent projects | Tasks |
| --- | --- | --- | --- | --- | --- | --- |
| swiss-dwellings | Zenodo 7215005 | CC BY 4.0 typical; **not verified** | unknown | **blocked 403** | n/a | geometry |
| cwicr | DataDrivenConstruction / Hugging Face | Apache-2.0 structure; national catalogues keep price terms | metadata yes; **prices not used as EGP** | **AR+EN catalogs** | **0** (catalog rows) | taxonomy, units |
| turkey-residential-boq | Zenodo 17952418 | unverified | unknown | **blocked 403** | n/a | BOQ parse |
| hypersim | Apple | LICENSE not verified (`/main` 404); historically research | **excluded** | skipped (size + permission) | n/a | renders |
| cubicasa5k | CubiCasa | **CC BY-NC 4.0** | **no** | **excluded** | n/a | floor plans |
| nigeria-finishes | Zenodo 21310227 | unverified | unknown | **blocked 403** | n/a | cost research |
| mhuc-egypt-materials | MHUC Egypt | site “all rights reserved” | listing only | HTML index, **no rate table** | n/a | local price reference |
| capmas-building-materials | CAPMAS | unverified | unknown | not ingested | n/a | local price reference |

Hardware: 4 CPU, no CUDA. CWICR catalogs ~5.3 MiB. Full CWICR parquet (~54 MiB AR) and Hypersim/CubiCasa image archives were not downloaded.

See `EXTERNAL_DATASET_LICENSE_AUDIT.md` for attribution and restrictions.
