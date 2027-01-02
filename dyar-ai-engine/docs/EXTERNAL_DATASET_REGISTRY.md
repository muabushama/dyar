# External dataset registry

Checked 2027-01-02 on this development VM. Foreign rates are never converted to EGP. Catalog rows and repeated floors are not independent DYAR projects.

| id | Publisher | License | Commercial | Download this run | Independent projects | Tasks |
| --- | --- | --- | --- | --- | --- | --- |
| resplan | GitHub `m-agour/ResPlan` | **CC BY 4.0** data (GitHub LICENSE); code MIT. Kaggle listing also shows CC BY-NC-SA; GitHub author LICENSE is the grant used | yes with attribution | GitHub zip | **0** (plans, not projects) | geometry, room area |
| gni-bim | TUM GNI / Zenodo 19722012 | **CC BY 4.0** | yes with attribution | Zenodo zips | **0** (224 IFC files / student models) | IFC quantities |
| large-scale-ifc | Hosseynzadeh et al. / Zenodo 23319644 | **CC BY 4.0** | embargoed until 2027-02-15 | record inspect only; files empty | **0** | IFC quantities |
| mlstruct-fp | MLSTRUCT | library MIT; dataset unverified | not established | **blocked form-gated** | **0** | floorplan images |
| capmas-egypt-retail | CAPMAS Egypt / HF packaging of publication 72 | official statistics; HF `license:other` | material-cost reference only | HF parquet | **0** | Egyptian retail material prices |
| mhuc-egypt-materials | MHUC Egypt | government publication | listing / reference | official 2026 PDF | **0** | local price listing |
| swiss-dwellings | Archilyse / Zenodo 7788422 | **CC BY 4.0** | yes with attribution | reused private bundle | **0** (3184 buildings) | geometry |
| cwicr | DataDrivenConstruction / Hugging Face | Apache-2.0 structure; national catalogues keep price terms | metadata yes; **prices not used as EGP** | reused catalogs | **0** (catalog rows) | taxonomy, units |
| turkey-residential-boq | Zenodo 17952418 | **CC BY 4.0** | yes with attribution | reused private bundle | **1** | BOQ parse |
| pakistan-qto | Zenodo 24916857 | **CC BY 4.0** | yes with attribution | reused private bundle | **0** (44 room pairs, not full buildings) | room QTO |
| uganda-boq | Figshare 30225241 | **CC BY 4.0** | yes with attribution | reused private bundle | **1** | BOQ text |
| nigeria-finishes | Zenodo 21310227 | **CC BY 4.0** | NGN aggregates only | reused private bundle | 60 aggregate cost records, **not EGP** | cost research (foreign) |
| ifc-samples | buildingSMART samples | **CC BY 4.0** | yes with attribution | reused | **0** | IFC quantity checks |
| hypersim | Apple | not verified; historically research | **excluded** | skipped | n/a | renders |
| cubicasa5k | CubiCasa | **CC BY-NC 4.0** | **no** | **excluded** | n/a | floor plans |

Hardware: CPU only, no CUDA, no paid APIs. Pickle conversion for ResPlan runs in an isolated subprocess that refuses credential-like environment variables.

See `EXTERNAL_DATASET_LICENSE_AUDIT.md` for attribution and restrictions.
