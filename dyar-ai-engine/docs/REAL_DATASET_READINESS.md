# Real dataset readiness (sanitized)

**Not ready for real training.**

| Gate | State |
| --- | --- |
| `GOOGLE_SERVICE_ACCOUNT_JSON` in this pod | **Missing** |
| `DYAR_DRIVE_FOLDER_ID` in this pod | **Missing** |
| `DYAR_DATA_ROOT` | Present (`/tmp/...`); not a Drive tree |
| `DYAR_ARTIFACT_ROOT` | Present (`/tmp/...`); not durable |
| Drive API call this run | **None** |
| Folder shared as Viewer | **Unverified** |
| Real holdout lock | **Not created** |
| Real ETL tables | **None** |

Hardware this VM: 4 CPUs, ~16 GiB RAM, ~245 GiB free disk, CPU-only. Resources are sufficient **after** credentials exist.

Owner setup remains [DATASET_SETUP.md](DATASET_SETUP.md). Bind the two missing variables on the **Cloud Agent environment** (not App Secrets) and start a new run so the pod actually receives them.

Do not treat synthetic Phase 7 metrics as company accuracy.
