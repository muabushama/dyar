"""Arabic-first MVP prediction UI. Does not load holdout targets."""

from __future__ import annotations

from pathlib import Path

from dyar_ai_engine.config import load_settings
from dyar_ai_engine.constants import PHASE, __version__


def _artifact_root() -> Path:
    settings = load_settings()
    candidates = []
    if settings.artifact_root:
        candidates.append(Path(settings.artifact_root))
    candidates.append(Path("artifacts"))
    for path in candidates:
        if (path / "etl" / "v2" / "contracted_quantities.parquet").is_file():
            return path
    return candidates[0]


def render() -> None:
    import streamlit as st

    st.set_page_config(page_title="ديار — تقدير الكميات", layout="wide")
    st.markdown(
        """
        <style>html, body, [class*="css"] { direction: rtl; text-align: right; }</style>
        """,
        unsafe_allow_html=True,
    )
    st.title("محرك ديار للتقدير")
    st.caption(f"المرحلة {PHASE} · الإصدار {__version__} · مسودة غير معتمدة للصرف")
    page = st.sidebar.radio(
        "القائمة",
        ("تقدير جديد", "النتائج", "التنزيل", "تقييم النموذج"),
    )
    artifact = _artifact_root()
    if not (artifact / "etl" / "v2" / "contracted_quantities.parquet").is_file():
        st.error("فهرس البيانات التاريخية غير موجود على هذا الجهاز. راجع DYAR_ARTIFACT_ROOT.")
        return
    if page == "تقدير جديد":
        _new(artifact)
    elif page == "النتائج":
        _results()
    elif page == "التنزيل":
        _download(artifact)
    else:
        _eval()


def _new(artifact: Path) -> None:
    import streamlit as st

    info = st.file_uploader("بيانات المشروع (اختياري)", type=["txt", "pdf"])
    drawing = st.file_uploader("مخطط هندسي ثنائي الأبعاد (PDF)", type=["pdf"])
    design = st.file_uploader("ملف التصميم الداخلي الحالي (PDF)", type=["pdf"])
    price_book = st.file_uploader("دفتر أسعار معتمد (اختياري)", type=["xlsx", "sqlite"])
    if st.button("توليد التقدير"):
        if drawing is None and design is None and info is None:
            st.error("يلزم ملف مخطط أو تصميم أو بيانات مشروع.")
            return
        from dyar_ai_engine.mvp.predict import run_predict

        staging = artifact / "mvp" / "uploads"
        staging.mkdir(parents=True, exist_ok=True)

        def _save(upload, default_name: str) -> Path | None:
            if upload is None:
                return None
            suffix = Path(getattr(upload, "name", default_name) or default_name).suffix
            if default_name.endswith(".pdf") and suffix.lower() != ".pdf":
                suffix = ".pdf"
            if default_name.startswith("info") and suffix.lower() not in {".txt", ".pdf"}:
                suffix = ".txt"
            path = staging / f"{Path(default_name).stem}{suffix or Path(default_name).suffix}"
            path.write_bytes(upload.getvalue())
            return path

        try:
            run = run_predict(
                artifact_root=artifact,
                drawing=_save(drawing, "drawing.pdf"),
                design=_save(design, "design.pdf"),
                info=_save(info, "info.txt"),
                price_book=_save(price_book, "price-book.xlsx") if price_book else None,
            )
        except FileNotFoundError as exc:
            st.error(f"تعذر القراءة: {exc}")
            return
        except Exception as exc:
            st.error(f"فشل التقدير: {exc}")
            return
        st.session_state["mvp_run"] = run
        st.success(f"تم حفظ التقدير: {run.result.run_id}. افتح قائمة النتائج.")


def _results() -> None:
    import streamlit as st

    run = st.session_state.get("mvp_run")
    if run is None:
        st.info("لا توجد نتيجة بعد. ابدأ من تقدير جديد.")
        return
    result = run.result
    st.subheader("جدول البنود المتوقع")
    rows = [
        {
            "البند": line.description_ar,
            "الوحدة": line.unit,
            "الكمية": str(line.quantity) if line.quantity is not None else "غير معروف",
            "السعر": str(line.unit_rate) if line.unit_rate is not None else "غير معروف",
            "الإجمالي": str(line.line_total) if line.line_total is not None else "جزئي",
            "المراجعة": line.review_status,
            "التصنيف": line.inclusion,
        }
        for line in result.lines
    ]
    st.dataframe(rows, use_container_width=True)
    st.write("إجمالي الفئات")
    totals = {
        key: str(value) if value is not None else "جزئي"
        for key, value in result.category_totals.items()
    }
    st.json(totals)
    if result.project_total_complete:
        st.metric("الإجمالي", str(result.project_total))
    else:
        st.warning(f"إجمالي جزئي: {result.project_total}")
    st.write("نواقص", result.missing_information)
    st.caption(result.banner)


def _download(artifact: Path) -> None:
    import streamlit as st

    run = st.session_state.get("mvp_run")
    if run is not None:
        st.subheader("تشغيل الجلسة الحالية")
        _download_run(run.files, run.directory)
    v3 = artifact / "mvp" / "phase7c"
    if not v3.is_dir():
        v3 = artifact / "mvp" / "phase7a1"
    if v3.is_dir():
        st.subheader("تشغيل الإصدار 3")
        files_v3 = {
            "boq": str(v3 / "DYAR_Predicted_BOQ_V3.xlsx"),
            "certificate": str(v3 / "DYAR_Forecast_Final_Certificate_V3.xlsx"),
            "audit": str(v3 / "DYAR_Calculation_Audit_V3.xlsx"),
        }
        _download_run(files_v3, v3)
    experiment = artifact / "mvp" / "mvp-20261228T070839Z"
    if experiment.is_dir():
        st.subheader("تجربة التطوير المحفوظة")
        v2 = artifact / "mvp" / "phase7a"
        if v2.is_dir():
            st.subheader("تشغيل الإصدار 2")
            files_v2 = {
                "boq": str(v2 / "DYAR_Predicted_BOQ_V2.xlsx"),
                "certificate": str(v2 / "DYAR_Forecast_Final_Certificate_V2.xlsx"),
                "audit": str(v2 / "DYAR_Calculation_Audit_V2.xlsx"),
            }
            _download_run(files_v2, v2)
        files = {
            "boq": str(experiment / "DYAR_Predicted_BOQ.xlsx"),
            "certificate": str(experiment / "DYAR_Forecast_Final_Certificate.xlsx"),
            "audit": str(experiment / "DYAR_Calculation_Audit.xlsx"),
        }
        _download_run(files, experiment)
    if run is None and not experiment.is_dir() and not v3.is_dir():
        st.info("لا توجد ملفات للتنزيل.")


def _download_run(files: dict[str, str], directory: Path) -> None:
    import streamlit as st

    for label, key in (
        ("بنود الكميات المتوقعة", "boq"),
        ("المستخلص المتوقع", "certificate"),
        ("تدقيق الحسابات", "audit"),
    ):
        path = Path(files.get(key, ""))
        if path.is_file():
            st.download_button(
                label,
                data=path.read_bytes(),
                file_name=path.name,
                key=f"dl-{directory.name}-{key}",
            )
    for label, name in (
        ("تقرير المقارنة", "DYAR_Prediction_Comparison.xlsx"),
        ("مقارنة الإصدار 2", "DYAR_Prediction_Comparison_V2.xlsx"),
        ("خط الأساس مقابل الإصدار 2", "DYAR_Baseline_vs_V2.xlsx"),
    ):
        comparison = directory / name
        if comparison.is_file():
            st.download_button(
                label,
                data=comparison.read_bytes(),
                file_name=comparison.name,
                key=f"dl-{directory.name}-{name}",
            )


def _eval() -> None:
    import streamlit as st

    run = st.session_state.get("mvp_run")
    experiment = None
    if run is not None:
        path = run.directory / "experiment.json"
        if path.is_file():
            import json

            experiment = json.loads(path.read_text(encoding="utf-8"))
    if not experiment:
        st.info("التقييم يظهر بعد تشغيل تجربة مشروع حقيقي (mvp-experiment).")
        return
    metrics = experiment.get("metrics", {})
    st.write("المتوقع مقابل الفعلي")
    st.json(metrics)
    st.caption("نماذج مدرّبة: k-NN عند التغطية. CatBoost غير مؤهل. الاعتماد: استرجاع + قواعد مشروع.")
    st.caption(f"إصدار التشغيل: {experiment.get('prediction_sha256', '')[:12]}")


if __name__ == "__main__":
    render()
