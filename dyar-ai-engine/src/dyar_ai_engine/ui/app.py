"""Arabic-first MVP prediction UI. Does not load holdout targets."""

from __future__ import annotations

from pathlib import Path

from dyar_ai_engine.config import load_settings
from dyar_ai_engine.constants import PHASE, __version__
from dyar_ai_engine.etl.versions import resolve_etl_version


def _artifact_root() -> Path:
    settings = load_settings()
    candidates = []
    if settings.artifact_root:
        candidates.append(Path(settings.artifact_root))
    candidates.append(Path("artifacts"))
    for path in candidates:
        if (path / "etl" / resolve_etl_version() / "contracted_quantities.parquet").is_file():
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
    if not (artifact / "etl" / resolve_etl_version() / "contracted_quantities.parquet").is_file():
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
    semantic = st.checkbox(
        "إضافة مرشحات بصرية من التصميم (تجريبي)",
        help="يتطلب تحليل ملف التصميم مسبقاً على هذا الجهاز. المرشحات للمراجعة وليست نطاقاً مؤكداً.",
    )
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

        design_path = _save(design, "design.pdf")
        vision = None
        if semantic:
            vision = _cached_evidence(artifact, design_path)
            if vision is None:
                st.error("لا توجد أدلة بصرية محفوظة لهذا الملف. شغّل predict من سطر الأوامر أولاً.")
                return
        try:
            run = run_predict(
                artifact_root=artifact,
                drawing=_save(drawing, "drawing.pdf"),
                design=design_path,
                info=_save(info, "info.txt"),
                price_book=_save(price_book, "price-book.xlsx") if price_book else None,
                pipeline="v1sel_v2qty_semantic" if vision else "v1sel_v2qty",
                vision=vision,
            )
        except FileNotFoundError as exc:
            st.error(f"تعذر القراءة: {exc}")
            return
        except Exception as exc:
            st.error(f"فشل التقدير: {exc}")
            return
        st.session_state["mvp_run"] = run
        st.success(f"تم حفظ التقدير: {run.result.run_id}. افتح قائمة النتائج.")


def _cached_evidence(artifact: Path, design: Path | None):
    """Interactive runs never start an hour of CPU inference; they reuse saved evidence."""
    from dyar_ai_engine.mvp.render_pages import load_render_deck
    from dyar_ai_engine.mvp.vision_compare import semantic_evidence

    if design is None:
        return None
    try:
        return semantic_evidence(load_render_deck(design), artifact, run_missing=False)
    except RuntimeError:
        return None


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
    if result.visual_evidence is not None:
        st.subheader("أدلة بصرية — مرشحات للمراجعة")
        st.dataframe(
            [
                {
                    "المكان": room.label,
                    "الصفحات": ", ".join(str(page) for page in room.pages),
                    "ظاهر": ", ".join(
                        name for name, level in room.features.items() if level == "present"
                    ),
                    "غير مؤكد": ", ".join(
                        name for name, level in room.features.items() if level == "uncertain"
                    ),
                }
                for room in result.visual_evidence.rooms
            ],
            use_container_width=True,
        )
    st.caption(result.banner)


def _download(artifact: Path) -> None:
    import streamlit as st

    run = st.session_state.get("mvp_run")
    if run is not None:
        st.subheader("تشغيل الجلسة الحالية")
        _download_run(run.files, run.directory)
    phase7d = artifact / "mvp" / "phase7d"
    for title, suffix in (("الافتراضي", "V1selV2qty"), ("مع المرشحات البصرية", "SEMANTIC")):
        files = {
            "boq": str(phase7d / f"DYAR_Predicted_BOQ_{suffix}.xlsx"),
            "certificate": str(phase7d / f"DYAR_Forecast_Final_Certificate_{suffix}.xlsx"),
            "audit": str(phase7d / f"DYAR_Calculation_Audit_{suffix}.xlsx"),
        }
        if Path(files["boq"]).is_file():
            st.subheader(f"المرحلة 7D — {title}")
            _download_run(files, phase7d, key=suffix)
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
    if run is None and not any(path.is_dir() for path in (experiment, v3, phase7d)):
        st.info("لا توجد ملفات للتنزيل.")


def _download_run(files: dict[str, str], directory: Path, *, key: str = "") -> None:
    import streamlit as st

    for label, kind in (
        ("بنود الكميات المتوقعة", "boq"),
        ("المستخلص المتوقع", "certificate"),
        ("تدقيق الحسابات", "audit"),
    ):
        path = Path(files.get(kind, ""))
        if path.is_file():
            st.download_button(
                label,
                data=path.read_bytes(),
                file_name=path.name,
                key=f"dl-{directory.name}-{key}-{kind}",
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
                key=f"dl-{directory.name}-{key}-{name}",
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
