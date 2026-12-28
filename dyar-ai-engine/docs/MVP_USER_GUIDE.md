# MVP user guide

Arabic-first draft estimation. Output is **not** an approved payment certificate.

## CLI prediction

```bash
cd dyar-ai-engine
python -m dyar_ai_engine predict --drawing plan.pdf --design design.pdf --info info.txt
```

Do **not** pass a historical certificate. Optional `--price-book` is an approved book only.

Outputs: `$DYAR_ARTIFACT_ROOT/mvp/<run_id>/DYAR_Predicted_BOQ.xlsx` and `DYAR_Forecast_Final_Certificate.xlsx` (banner: مستخلص متوقع — غير معتمد للصرف).

## Development experiment

```bash
python -m dyar_ai_engine mvp-experiment
```

Saves the prediction, then compares to the left-out project’s contracted lines.

## Streamlit

```bash
cd dyar-ai-engine
streamlit run src/dyar_ai_engine/ui/app.py
```

Screens: تقدير جديد، النتائج، التنزيل، تقييم النموذج.

There is **no** public download URL. Real files stay on the private artifact disk. Do not publish this app with company PDFs.

## Tests

```bash
python -m pytest
python -m ruff check src tests
```
