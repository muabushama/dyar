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

## Excluded

| Source | Decision | Why |
| --- | --- | --- |
| CubiCasa5K | excluded | CC BY-NC 4.0. No commercial training. |
| Apple Hypersim | excluded | Commercial permission not established; huge RGB-D archive; no GPU. |
| Swiss Dwellings, Turkey BOQ, Nigeria finishes | not downloaded | Zenodo **403** unusual-traffic. License/commercial use **not established** without the record page. |
| CAPMAS microdata | not ingested | Permission and bulk extract not verified. |
| MHUC bulletins | index only | Government copyright notice; PDFs not pulled; no invented EGP rates. |

## Egyptian pricing

International catalogs stay in their currency. No FX conversion into Egyptian selling prices.
