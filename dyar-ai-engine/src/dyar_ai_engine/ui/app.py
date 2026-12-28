"""Arabic-first MVP prediction UI. Does not load holdout targets."""

from __future__ import annotations

from pathlib import Path

from dyar_ai_engine.config import load_settings
from dyar_ai_engine.constants import PHASE, __version__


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
    settings = load_settings()
    artifact = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    if page == "تقدير جديد":
        _new(artifact)
    elif page == "النتائج":
        _results()
    elif page == "التنزيل":
        _download()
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

        def _save(upload, name: str) -> Path | None:
            if upload is None:
                return None
            path = staging / name
            path.write_bytes(upload.getvalue())
            return path

        run = run_predict(
            artifact_root=artifact,
            drawing=_save(drawing, "drawing.pdf"),
            design=_save(design, "design.pdf"),
            info=_save(info, "info.txt"),
            price_book=_save(price_book, "price-book.xlsx") if price_book else None,
        )
        st.session_state["mvp_run"] = run
        st.success(f"تم حفظ التقدير: {run.result.run_id}")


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


def _download() -> None:
    import streamlit as st

    run = st.session_state.get("mvp_run")
    if run is None:
        st.info("لا توجد ملفات للتنزيل.")
        return
    for label, key in (
        ("بنود الكميات المتوقعة", "boq"),
        ("المستخلص المتوقع", "certificate"),
        ("تدقيق الحسابات", "audit"),
    ):
        path = Path(run.files.get(key, ""))
        if path.is_file():
            st.download_button(label, data=path.read_bytes(), file_name=path.name)
    comparison = run.directory / "DYAR_Prediction_Comparison.xlsx"
    if comparison.is_file():
        st.download_button(
            "تقرير المقارنة", data=comparison.read_bytes(), file_name=comparison.name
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
    st.caption("نماذج مدرّبة: لا. الاعتماد: وسيط تاريخي / استرجاع.")
    st.caption(f"إصدار التشغيل: {experiment.get('prediction_sha256', '')[:12]}")


if __name__ == "__main__":
    render()
