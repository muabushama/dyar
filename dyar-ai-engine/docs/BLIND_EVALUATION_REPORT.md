# Blind evaluation report

Sanitized. One-time owner-authorized evaluation of the locked ninth project.
Frozen release candidate `8a8118eff527fe4f5e7a15e261887e0b6c4eb9dd`. Default `v1sel_median` on `etl/v3`.
Predictions used only original pre-construction PDFs. The predicted BOQ and forecast certificate were hashed before target workbooks were opened. Nothing was retrained. This branch does not merge or deploy.

## Acceptance status

**CONDITIONAL INTERNAL PILOT.** Not accepted for autonomous commercial use.

Owner commercial targets (precision 0.85, recall 0.90, F1 0.87, quantity error 0.15, cost error 0.10) are unmet on this holdout. The status stays the frozen internal-pilot class. Do not treat the forecast certificate as an approved payment.

## Freeze verification

| Check | Result |
| --- | --- |
| Git commit | `8a8118eff527fe4f5e7a15e261887e0b6c4eb9dd` |
| Working tree | clean at VERIFY |
| Protocol eval-2 | `5b0152c54a69624b253ee784b1d66f76a59e5b0ab0536ff498c54c472d0c4c40` |
| Contracted parquet | `87dccd3ab6ec270380d6af8209541017bbade71b84088e978180096156a2db46` |
| Strategy | `v1sel_median` (freeze `selected_default`) |
| Isolation | landlock |
| Runtime | 36.0 s, 653 MB peak |

## Inputs

Two pre-construction PDFs admitted (one 2D, one 3D). The 2D file did not meet the automatic plan/deck classifier and was admitted only because the owner authorized the original pre-construction inputs. Spreadsheets and certificate files were refused until after the seal. No project-info text file was present.

## Sealed prediction hashes

Written before any target workbook was opened. Seal 02 Jan 2027, 06:47 Africa/Cairo.

| Artifact | SHA-256 |
| --- | --- |
| `prediction.json` | `0d063698fff9423e6c14c65e27adbef379c28f97250b713e953b160893348780` |
| `DYAR_BOQ.xlsx` | `fb8134f0976389ffc51a90de5be6e76814746d8a579c34a52a4537355a6258c2` |
| `DYAR_Forecast_Certificate.xlsx` | `07ade5299a6a0d2aac69b56af0fad2824b6736cad132a6eba351d321ab9598b7` |

Holdout target fingerprint (contracted, after seal): `198c48384bd2f76adae7b776f966801703da8bf1aa2b4e16f9975c6415cee087`. This is not the eight-project development fingerprint.

## Required items (primary)

| | Blind holdout | Development eval-2 (context only) | Commercial target |
| --- | ---: | ---: | ---: |
| Precision | 0.4731 | 0.5701 | 0.85 |
| Recall | 0.6984 | 0.5896 | 0.90 |
| F1 | 0.5641 | 0.5724 | 0.87 |
| Matched / predicted / actual | 44 / 93 / 63 | — | — |
| Missing | 19 | — | — |
| Extra | 49 | — | — |

Listed view: precision 0.5806, recall 0.4390, F1 0.5000 (54 / 93 / 123). Extra versus the listed catalog is 39; 69 listed rows were not predicted.

Missing required families: ceramic tile, electrical, gypsum ceiling, kitchen, marble, porcelain tile, waterproofing, window, and several `other` identities. Extra predictions are mostly `other`, doors, electrical, sanitary, plaster, paint, and unmatched tile sizes.

## Quantity

| | Blind | Development | Target |
| --- | ---: | ---: | ---: |
| Coverage | 0.6984 (44 of 63) | — | — |
| Matched error | 0.3011 | — | — |
| All-target error | 0.5119 | 0.5398 | 0.15 |
| Within 20% of all targets | 0.1746 | — | — |
| Incompatible units | 0 | — | — |

All-target WAPE by compatible unit:

| Unit | Targets | Compared | Matched WAPE | All-target WAPE |
| --- | ---: | ---: | ---: | ---: |
| lump_sum | 2 | 2 | 0.000 | 0.000 |
| lm | 6 | 4 | 0.205 | 0.348 |
| pcs | 41 | 32 | 0.571 | 0.593 |
| m2 | 14 | 6 | 1.181 | 1.092 |

## Pricing and comparable financial error

Pricing coverage of the prediction is **1.0** (every required predicted line has a rate). Priced-target value coverage is 0.5056. Comparable cost error (predicted quantity × predicted rate, no substitution of actual rates) is **0.7482** against the development 0.6851 and the commercial 0.10. Extra predicted items are 1.06× the priced required value. The predicted total is 1.77× the priced required total.

## High-value mistakes

The 80% value set has 28 required items; **12 of those 28 were missing** (missing-value share 0.494). Largest quantity/rate errors among matched high-value lines include plaster (actual 80 m² vs predicted 360 m²) and a large `other` m² line (280 vs 440). Largest missing identities include ceramic m², electrical pcs, porcelain 120×60, and kitchen m².

## Arithmetic

**Correct.** 93 lines, 0 wrong line totals, 0 wrong category totals, project total matches the required lines.

## Unsupported metrics

Certificate reconciliation is **unsupported**: one certificate workbook was present after the seal, but no independent certificate total could be read. No certificate amount is reported. No other requested metric was unavailable.

## Private workbooks

Owner-only comparison files (not in git): `DYAR_Blind_Comparison.xlsx` and `DYAR_Prediction_Comparison.xlsx` under the private blind-acceptance bundle.

## What this does not change

The freeze commit is unchanged. Models were not refit. CatBoost stays gated. Canonical mappings stay provisional. Do not merge to `main`. Do not deploy.
