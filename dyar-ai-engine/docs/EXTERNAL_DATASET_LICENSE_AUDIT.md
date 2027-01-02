# External dataset license audit

## Ingested

**CWICR** — https://huggingface.co/datasets/DataDrivenConstruction/cwicr-construction-rates

- Publisher: Artem Boiko / DataDrivenConstruction (2026).
- Dataset structure / pipeline / derived metadata: **Apache-2.0**.
- Underlying rate codes and prices: national catalogues; **those terms govern commercial redistribution of raw numeric values**.
- This run stored **catalog names, units, categories, locale, currency code**. AED/CAD averages were **not** converted to EGP and **not** written into DYAR selling rates.
- Attribution: Boiko, Artem and DataDrivenConstruction, *CWICR — Construction Works, Items, Costs & Resources (30 Countries)*, Hugging Face, 2026.
- Redistribution: do not commit the CSV catalogs to git (kept under `DYAR_EXTERNAL_ROOT` outside the repo).
- Model weights: none shipped by the dataset. A local Ridge classifier was fit on **names → family** only.

## Excluded or blocked this run

| Source | Decision | Why |
| --- | --- | --- |
| CubiCasa5K | excluded | CC BY-NC 4.0. No commercial training. |
| Apple Hypersim | excluded | Commercial permission not established; huge RGB-D archive; no GPU. |
| Large-Scale IFC (Zenodo 23319644) | embargoed | CC BY 4.0 verified; files empty until 2027-02-15. Predecessor 20788323 was deleted for personal data. |
| MLSTRUCT-FP dataset archive | blocked | Google Form gate. Library MIT is not a dataset grant. |
| CAPMAS unpublished microdata | not ingested | Official publication 72 retail parquet is used instead. |

## Added 2027-01-02 (global engineering + Egyptian finance)

**ResPlan** — https://github.com/m-agour/ResPlan

- Data LICENSE on GitHub: **CC BY 4.0**. Code MIT.
- Kaggle listing also shows CC BY-NC-SA 4.0; this engine uses the GitHub author LICENSE only.
- Pickle is converted to JSONL in an isolated process that refuses `DYAR_*` / `GOOGLE_*` / cloud-credential environment variables.
- Plans are residential layouts, **not** DYAR projects.

**GNI BIM Dataset** — Zenodo 19722012, DOI 10.5281/zenodo.19722012

- **CC BY 4.0**. 224 anonymized student IFC files. Not DYAR finishing projects.
- Wall-to-floor ratios use published or extruded quantities. Height is not invented.

**CAPMAS average retail prices of building materials** — publication 72 via the Hugging Face parquet packaging of the official series.

- Currency **EGP / L.E.** only. Inserted as `material_cost`, never `selling_rate`.
- Hugging Face packaging is `license:other`; values are treated as dated official statistics, not a selling book.
- Annual change-rate indicators are skipped.

**MHUC 2026 building-materials bulletin** — official PDF listing. Not copied into selling rates.

Swiss Dwellings, Turkey BOQ, Uganda BOQ, Pakistan QTO, CWICR, and IFC samples remain **reused private bundles** from earlier licensed ingest. Nigeria NGN aggregates stay foreign.

## Egyptian pricing

International catalogs stay in their currency. No FX conversion into Egyptian selling prices. The independent book is `egypt-v1` under `$DYAR_ARTIFACT_ROOT/pricing/egypt-v1.sqlite` (gitignored).

