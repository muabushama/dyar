# MVP user guide

Arabic-first draft estimation. Output is **not** an approved payment certificate.

The standalone application guide is `docs/USER_GUIDE_AR.md`.

## CLI prediction

```bash
cd dyar-ai-engine
python -m dyar_ai_engine predict --drawing plan.pdf --design design.pdf --info info.txt
python -m dyar_ai_engine estimate --drawing plan.pdf --design design.pdf --info info.txt
```

Do **not** pass a historical certificate. Optional `--price-book` is an approved book only.

`predict` still writes `$DYAR_ARTIFACT_ROOT/mvp/<run_id>/`. `estimate` writes a private folder under `$DYAR_ARTIFACT_ROOT/estimates/<run_id>/` with `DYAR_BOQ.xlsx`, `DYAR_Forecast_Certificate.xlsx` and `DYAR_Estimation_Audit.xlsx` (banner: مستخلص متوقع — غير معتمد للصرف). Runs record the strategy and the ETL data version. The default strategy is `v1sel_median` on `etl/v3`. `v1sel_v2qty` stays selectable.

## Development experiment

```bash
python -m dyar_ai_engine mvp-experiment
```

Saves the prediction, then compares to the left-out project’s contracted lines.

## Streamlit

```bash
cd dyar-ai-engine
python -m dyar_ai_engine app
```

The app binds to loopback only. Screens: تقدير مشروع جديد، تحليل المستندات، جدول الكميات المتوقع، المستخلص المتوقع، المراجعة والتصحيح، تنزيل ملفات إكسل، معلومات النموذج والتقييم.

There is **no** public download URL. Real files stay on the private artifact disk. Do not publish this app with company PDFs. The app never starts vision inference; use `vision-prepare --design` first if saved evidence is required.

## Tests

```bash
python -m pytest
python -m ruff check src tests
```
