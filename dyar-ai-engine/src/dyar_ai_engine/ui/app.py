"""Arabic-first estimation app. Loopback only. Local vision is an explicit action."""

from __future__ import annotations

import html
import json
import os
from decimal import Decimal
from pathlib import Path

from dyar_ai_engine.config import load_settings
from dyar_ai_engine.constants import __version__
from dyar_ai_engine.estimator import labels
from dyar_ai_engine.estimator.corrections import load_approval, load_history, record
from dyar_ai_engine.estimator.exports import CANONICAL_NAME, CORRECTIONS_NAME
from dyar_ai_engine.estimator.intake import Upload
from dyar_ai_engine.estimator.numbers import parse_optional_number
from dyar_ai_engine.estimator.service import EstimateRequest, estimate, open_run, refresh_workbooks
from dyar_ai_engine.estimator.storage import list_runs, run_directory
from dyar_ai_engine.estimator.strategy import DEFAULT_DATA_VERSION, load_strategy
from dyar_ai_engine.estimator.types import Estimate, EstimatorError
from dyar_ai_engine.estimator.workbooks import (
    AUDIT_NAME,
    BOQ_NAME,
    CERTIFICATE_NAME,
    COMPARISON_NAME,
)
from dyar_ai_engine.etl.versions import resolve_etl_version
from dyar_ai_engine.ui.theme import logo_data_uri, stylesheet

PAGES = (
    "تقدير مشروع جديد",
    "تحليل المستندات",
    "القياسات الهندسية",
    "جدول الكميات المتوقع",
    "المستخلص المتوقع",
    "المراجعة والتصحيح",
    "مراجعة البنود",
    "أرشيف المشروعات",
    "تنزيل ملفات إكسل",
    "معلومات النموذج والتقييم",
)
LOOPBACK = {"127.0.0.1", "localhost", "::1"}


def _artifact_root() -> Path:
    settings = load_settings()
    candidates = []
    if settings.artifact_root:
        candidates.append(Path(settings.artifact_root))
    candidates.append(Path("artifacts"))
    version = resolve_etl_version(
        os.environ.get("DYAR_ETL_VERSION", "").strip() or DEFAULT_DATA_VERSION
    )
    for path in candidates:
        if (path / "etl" / version / "contracted_quantities.parquet").is_file():
            return path
        if (path / "etl" / "v2" / "contracted_quantities.parquet").is_file():
            return path
    return candidates[0]


def render() -> None:
    import streamlit as st

    st.set_page_config(
        page_title="ديار — تقدير الكميات",
        layout="wide",
        initial_sidebar_state="auto",
    )
    _require_loopback()
    theme = st.sidebar.radio("المظهر", ("فاتح", "داكن"), horizontal=True)
    st.markdown(stylesheet("dark" if theme == "داكن" else "light"), unsafe_allow_html=True)
    _fit_narrow_sidebar()
    page = st.sidebar.radio("القائمة", PAGES)
    artifact = _artifact_root()
    try:
        data_version = load_strategy(artifact).data_version
    except EstimatorError:
        data_version = DEFAULT_DATA_VERSION
    st.markdown(
        "<div class='dyar-header'>"
        f"<img src='{logo_data_uri()}' alt='ديار'/>"
        "<div><h1>محرك ديار للتقدير</h1>"
        f"<p>إصدار التقدير {__version__} · إصدار البيانات {data_version}</p>"
        "<span class='dyar-badge badge-warn'>مستخلص متوقع — غير معتمد للصرف</span>"
        "</div></div>",
        unsafe_allow_html=True,
    )
    runs = list_runs(artifact)
    chosen = st.sidebar.selectbox(
        "التقدير الحالي",
        ["—"] + runs,
        index=(runs.index(st.session_state["run_id"]) + 1)
        if st.session_state.get("run_id") in runs
        else 0,
    )
    if chosen != "—":
        st.session_state["run_id"] = chosen
    current = _current(artifact)
    if page == PAGES[0]:
        _new(artifact)
    elif page == PAGES[7]:
        _dataset(artifact)
    elif page == PAGES[6]:
        _canonical(artifact, current)
    elif current is None:
        st.info("لا يوجد تقدير مفتوح. ابدأ من تقدير مشروع جديد.")
    elif page == PAGES[1]:
        _analysis(artifact, current)
    elif page == PAGES[2]:
        _measurements(artifact, current)
    elif page == PAGES[3]:
        _boq(current)
    elif page == PAGES[4]:
        _certificate(current)
    elif page == PAGES[5]:
        _review(artifact, current)
    elif page == PAGES[8]:
        _downloads(artifact, current)
    else:
        _model(artifact, current)


def _fit_narrow_sidebar() -> None:
    import streamlit.components.v1 as components

    components.html(
        """
        <script>
        const doc = window.parent.document;
        const win = window.parent;
        let opened = false;
        function sideEl() { return doc.querySelector('section[data-testid="stSidebar"]'); }
        function hide() {
          const side = sideEl();
          if (!side || win.innerWidth > 800 || opened) return;
          const box = side.getBoundingClientRect();
          if (box.right > 0) {
            side.style.setProperty('transform', 'translateX(-120vw)', 'important');
          }
        }
        function show() {
          opened = true;
          const side = sideEl();
          if (side) side.style.removeProperty('transform');
        }
        doc.addEventListener('click', (event) => {
          const target = event.target.closest('button');
          if (!target) return;
          const name = target.getAttribute('aria-label') || target.getAttribute('title') || '';
          if (name === 'Expand sidebar') show();
          if (name === 'Collapse sidebar') { opened = false; setTimeout(hide, 50); }
        }, true);
        hide();
        setTimeout(hide, 300);
        win.addEventListener('resize', () => { if (!opened) hide(); });
        </script>
        """,
        height=0,
    )


def _require_loopback() -> None:
    import streamlit as st

    address = (
        os.environ.get("STREAMLIT_SERVER_ADDRESS")
        or st.get_option("server.address")
        or ""
    )
    if address not in LOOPBACK:
        st.error("هذا التطبيق يعمل على هذا الجهاز فقط، ولا يُفتح على عنوان عام.")
        st.stop()


def _current(artifact: Path) -> Estimate | None:
    import streamlit as st

    run_id = st.session_state.get("run_id")
    if not run_id:
        return None
    try:
        return open_run(artifact, str(run_id))
    except EstimatorError as exc:
        st.error(str(exc))
        return None


def _new(artifact: Path) -> None:
    import streamlit as st

    st.subheader("تقدير مشروع جديد")
    st.markdown(
        "<div class='step'><strong>1</strong> سمِّ المشروع. "
        "<strong>2</strong> ارفع ما يتوفر من بيانات ومخططات وتصميم. "
        "<strong>3</strong> ولّد التقدير. المستخلص الفعلي ليس مدخلاً.</div>",
        unsafe_allow_html=True,
    )
    name = st.text_input("اسم المشروع", value="مشروع جديد")
    infos = st.file_uploader(
        "بيانات المشروع (اختياري)", type=["txt", "pdf"], accept_multiple_files=True
    )
    drawings = st.file_uploader(
        "مخططات ثنائية الأبعاد (PDF)", type=["pdf"], accept_multiple_files=True
    )
    designs = st.file_uploader(
        "ملفات التصميم الداخلي (PDF)", type=["pdf"], accept_multiple_files=True
    )
    specs = st.file_uploader(
        "المواصفات (اختياري)", type=["txt", "pdf"], accept_multiple_files=True
    )
    price_book = st.file_uploader("دفتر أسعار معتمد (اختياري)", type=["xlsx"])
    semantic = st.checkbox(
        "إضافة مرشحات بصرية من التصميم (تجريبي)",
        help="يستخدم الأدلة المحفوظة فقط. المرشحات للمراجعة وليست نطاقاً مؤكداً.",
    )
    if st.button("توليد التقدير"):
        uploads_info = _uploads(infos)
        uploads_draw = _uploads(drawings)
        uploads_design = _uploads(designs)
        uploads_spec = _uploads(specs)
        if not (uploads_info or uploads_draw or uploads_design or uploads_spec):
            st.error("يلزم ملف مخطط أو تصميم أو بيانات مشروع أو مواصفات.")
            return
        if semantic:
            design_path = _first_design_path(artifact, uploads_design)
            if _cached_evidence(artifact, design_path) is None:
                st.error(
                    "لا توجد أدلة بصرية محفوظة لهذا الملف. "
                    "جهّزها بأمر vision-prepare على هذا الجهاز، ثم أعد المحاولة."
                )
                return
        try:
            with st.spinner("جارٍ قراءة الملفات وحساب التقدير…"):
                result = estimate(
                    EstimateRequest(
                        artifact_root=artifact,
                        project_name=name,
                        infos=uploads_info,
                        drawings=uploads_draw,
                        designs=uploads_design,
                        specs=uploads_spec,
                        price_books=_uploads(price_book),
                        visual=semantic,
                    )
                )
        except EstimatorError as exc:
            st.error(str(exc))
            return
        st.session_state["run_id"] = result.run_id
        st.success("تم حفظ التقدير. افتح تحليل المستندات أو جدول الكميات.")


def _cached_evidence(artifact: Path, design: Path | None):
    """Interactive runs never start vision inference; they reuse saved evidence."""
    from dyar_ai_engine.mvp.render_pages import load_render_deck
    from dyar_ai_engine.mvp.vision_compare import semantic_evidence

    if design is None:
        return None
    try:
        return semantic_evidence(load_render_deck(design), artifact, run_missing=False)
    except RuntimeError:
        return None


def _analysis(artifact: Path, estimate_now: Estimate) -> None:
    import streamlit as st

    st.subheader("تحليل المستندات")
    analysis = estimate_now.analysis
    _pairs(
        [
            ("المشروع", estimate_now.project_name),
            ("نوع العقار", labels.PROPERTY.get(analysis.property_type or "", "غير معروف")),
            (
                "المقياس المطبوع",
                labels.number(analysis.printed_scale) if analysis.printed_scale else "غير معروف",
            ),
            ("إصدار البيانات", labels.data_version(estimate_now.strategy.data_version)),
        ]
    )
    st.markdown("#### المساحات")
    _table(
        ("النوع", "المساحة م²", "المستند"),
        [
            (
                {"indoor": "داخلية", "outdoor": "خارجية", "roof": "السطح"}[item.kind],
                labels.number(item.value_m2),
                item.document,
            )
            for item in analysis.areas
        ],
        numeric={1},
    )
    st.markdown("#### الغرف المذكورة")
    _table(
        ("الغرفة", "المستند"),
        [(item.label, item.document) for item in analysis.rooms],
    )
    st.markdown("#### الأبعاد المقروءة")
    _table(
        ("النص", "المستند"),
        [(item.label, item.document) for item in analysis.dimensions],
    )
    st.markdown("#### التشطيبات المستنتجة من النص")
    _table(
        ("الفئة", "المستندات"),
        [
            (labels.family(name), "، ".join(docs))
            for name, docs in analysis.finishes.items()
        ],
    )
    st.markdown("#### الأدلة البصرية")
    st.write(
        "التحليل البصري محلي على هذا الجهاز فقط. الصفحات المحللة سابقاً لا تُعاد. "
        "الملاحظات مرشحات للمراجعة وليست كميات."
    )
    _vision_actions(artifact, estimate_now)
    if not analysis.visual:
        st.write("لا يوجد ملف تصميم، أو لا توجد صفحات عرض للتحليل.")
    for status in analysis.visual:
        st.write(
            f"{status.document}: حُلّل {status.analysed} من {status.renders} صفحة عرض."
        )
        _table(
            ("المكان", "الصفحات", "ظاهر", "غير مؤكد"),
            [
                (
                    room.label,
                    "، ".join(str(page) for page in room.pages),
                    "، ".join(labels.feature(name) for name in room.present) or "—",
                    "، ".join(labels.feature(name) for name in room.uncertain) or "—",
                )
                for room in status.rooms
            ],
        )
    if analysis.missing:
        st.warning("نواقص: " + "، ".join(labels.missing(item) for item in analysis.missing))
    for warning in [*analysis.warnings, *estimate_now.warnings]:
        st.warning(labels.missing(warning) if warning.startswith("area_conflict:") else warning)
    st.markdown("#### الملفات")
    _table(
        ("الدور", "الاسم", "الصفحات", "المقروء"),
        [
            (
                labels.ROLES.get(item.role, item.role),
                item.display_name,
                "—" if item.pages is None else str(item.pages),
                "—" if item.pages_read is None else str(item.pages_read),
            )
            for item in estimate_now.documents
        ],
        numeric={2, 3},
    )


def _vision_actions(artifact: Path, estimate_now: Estimate) -> None:
    import streamlit as st

    from dyar_ai_engine.estimator.storage import run_directory
    from dyar_ai_engine.estimator.vision_job import load_job, request_cancel

    directory = run_directory(artifact, estimate_now.run_id)
    job = load_job(directory)
    if job.status != "idle":
        st.write(
            f"الحالة: {job.status} — {job.analysed}/{job.total} "
            f"(من الذاكرة {job.cached}، استدلال جديد {job.inferred}، فشل {job.failed})"
        )
        if job.error:
            st.error(job.error)
    cols = st.columns(3)
    if cols[0].button("تحليل التصميم بصرياً (محلي)"):
        try:
            from dyar_ai_engine.estimator.vision_job import analyse_designs, design_files

            analyse_designs(
                artifact_root=artifact,
                directory=directory,
                designs=design_files(directory, estimate_now),
            )
            refresh_workbooks(artifact, estimate_now.run_id)
            st.rerun()
        except EstimatorError as exc:
            st.error(str(exc))
    if cols[1].button("إلغاء التحليل"):
        request_cancel(directory)
        st.info("طُلب الإلغاء. الصفحات المحفوظة تبقى في الذاكرة المؤقتة.")
    if cols[2].button("تحديث حالة التحليل"):
        st.rerun()


def _measurements(artifact: Path, estimate_now: Estimate) -> None:
    import pandas as pd
    import streamlit as st

    from dyar_ai_engine.estimator.measurements import (
        ROOM_TYPES,
        ProjectMeasurements,
        coverage_report,
        load_measurements,
        parse_room_form,
        save_measurements,
    )
    from dyar_ai_engine.estimator.storage import run_directory

    st.subheader("القياسات الهندسية")
    st.write(
        "أدخل أو أكّد قياسات المهندس. الكميات المحسوبة منها تُوسم كقياس موثّق، "
        "ولا تُخلط مع تنبؤ النموذج. لا تُخترع بنود مخفية."
    )
    directory = run_directory(artifact, estimate_now.run_id)
    existing = load_measurements(directory)
    default_rows = [
        {
            "label": room.label,
            "room_type": room.room_type,
            "length_m": None if room.length_m is None else float(room.length_m),
            "width_m": None if room.width_m is None else float(room.width_m),
            "floor_area_m2": None if room.floor_area_m2 is None else float(room.floor_area_m2),
            "ceiling_height_m": None
            if room.ceiling_height_m is None
            else float(room.ceiling_height_m),
            "wall_lengths_m": ",".join(format(item, "f") for item in room.wall_lengths_m),
            "door_count": next(
                (item.count for item in room.openings if item.kind == "door"), None
            ),
            "window_count": next(
                (item.count for item in room.openings if item.kind == "window"), None
            ),
            "door_width_m": None,
            "door_height_m": None,
            "window_width_m": None,
            "window_height_m": None,
            "finishes": ",".join(room.finishes),
            "confirmed": room.confirmed,
        }
        for room in (existing.rooms if existing else [])
    ] or [
        {
            "label": "",
            "room_type": "living",
            "length_m": None,
            "width_m": None,
            "floor_area_m2": None,
            "ceiling_height_m": None,
            "wall_lengths_m": "",
            "door_count": None,
            "window_count": None,
            "door_width_m": None,
            "door_height_m": None,
            "window_width_m": None,
            "window_height_m": None,
            "finishes": "",
            "confirmed": True,
        }
    ]
    table = st.data_editor(
        pd.DataFrame(default_rows),
        num_rows="dynamic",
        use_container_width=True,
        column_config={
            "room_type": st.column_config.SelectboxColumn("نوع الغرفة", options=list(ROOM_TYPES)),
            "label": "الغرفة",
            "confirmed": "مؤكد",
        },
    )
    scope = st.text_input(
        "النطاق التعاقدي (عائلات مفصولة بفاصلة، اتركه فارغاً إن كان غير محدد)",
        value=",".join(existing.contractual_scope) if existing else "",
    )
    finishes = st.text_input(
        "مواد التشطيب على مستوى المشروع",
        value=",".join(existing.finishes) if existing else "",
    )
    reviewer = st.text_input("اسم المراجع")
    reason = st.text_input("سبب اعتماد القياسات")
    if st.button("حفظ القياسات وإعادة حساب الكميات المدعومة"):
        try:
            rooms = parse_room_form(table.to_dict(orient="records"))
            payload = ProjectMeasurements(
                rooms=rooms,
                contractual_scope=[part.strip() for part in scope.split(",") if part.strip()],
                finishes=[part.strip() for part in finishes.split(",") if part.strip()],
                reviewer=reviewer.strip(),
                reason=reason.strip(),
            )
            save_measurements(directory, payload)
            refresh_workbooks(artifact, estimate_now.run_id)
            st.success("حُفظت القياسات. الكميات المدعومة أصبحت قياساً موثّقاً.")
            st.rerun()
        except EstimatorError as exc:
            st.error(str(exc))
    if existing:
        report = coverage_report(existing)
        st.markdown("#### تغطية القياسات")
        _pairs(
            [
                ("الغرف المؤكدة", str(report["rooms"])),
                ("مساحة الأرض", str(report["floor_area_m2"] or "غير معروف")),
                ("مساحة السقف", str(report["ceiling_area_m2"] or "غير معروف")),
                ("مساحة الحوائط", str(report["wall_area_m2"] or "غير معروف")),
                ("المحيط", str(report["perimeter_m"] or "غير معروف")),
                ("أبواب", str(report["door_count"] or "غير معروف")),
                ("شبابيك", str(report["window_count"] or "غير معروف")),
                ("المصدر", "مهندس — ليس تنبؤاً"),
            ]
        )


def _canonical(artifact: Path, estimate_now: Estimate | None) -> None:
    import streamlit as st

    from dyar_ai_engine.estimator.exports import export_canonical_review, import_canonical_review
    from dyar_ai_engine.estimator.storage import run_directory

    st.subheader("مراجعة البنود عالية الأثر")
    st.write(
        "واحد وخمسون مرشحاً مؤقتاً. لا يُعتمد تطابق غامض تلقائياً. "
        "القرارات: اعتماد / رفض / تعديل. التعديل يبقى مؤقتاً حتى المراجعة."
    )
    if st.button("تصدير ملف المراجعة"):
        try:
            directory = (
                run_directory(artifact, estimate_now.run_id) if estimate_now is not None else None
            )
            path = export_canonical_review(artifact, directory)
            st.download_button(
                "تنزيل DYAR_Canonical_Review.xlsx",
                data=path.read_bytes(),
                file_name=CANONICAL_NAME,
                key="canonical-download",
            )
        except Exception as exc:
            st.error("تعذر تصدير المراجعة على هذا الجهاز.")
            st.caption(str(exc)[:200])
    uploaded = st.file_uploader("استيراد قرارات المراجعة", type=["xlsx"])
    if uploaded is not None and st.button("تطبيق القرارات المستوردة"):
        try:
            from dyar_ai_engine.estimator.storage import private_directory, write_private

            folder = private_directory(artifact / "canonical")
            path = folder / "uploaded-review.xlsx"
            write_private(path, uploaded.getvalue())
            result = import_canonical_review(artifact, path)
            st.success(
                f"قُرئت القرارات. المعتمد: {result.get('applied', 0)}. "
                f"المرفوض: {result.get('refused', 0)}. الاعتماد التلقائي: 0."
            )
        except Exception as exc:
            st.error("ملف المراجعة غير صالح أو لا يطابق البيانات الحالية.")
            st.caption(str(exc)[:200])


def _dataset(artifact: Path) -> None:
    import streamlit as st

    from dyar_ai_engine.estimator.dataset import (
        add_project,
        approve_labels,
        list_projects,
        write_reserved,
    )
    st.subheader("أرشيف المشروعات المكتملة")
    st.write(
        "أضف مشروعاً مكتملاً كوحدة مستقلة. المدخلات قبل التنفيذ منفصلة عن التسميات. "
        "لا يُعاد التدريب تلقائياً. مشروع التقييم التاريخي محجوز."
    )
    write_reserved(artifact)
    name = st.text_input("اسم المشروع المكتمل")
    infos = st.file_uploader("بيانات المشروع الأصلية", type=["txt", "pdf"], key="ds-info")
    drawings = st.file_uploader(
        "مخططات 2D", type=["pdf"], key="ds-draw", accept_multiple_files=True
    )
    designs = st.file_uploader(
        "تصميم داخلي قائم", type=["pdf"], key="ds-des", accept_multiple_files=True
    )
    specs = st.file_uploader("مواصفات", type=["txt", "pdf"], key="ds-spec")
    boq = st.file_uploader("جدول كميات معتمد", type=["xlsx", "pdf"], key="ds-boq")
    executed = st.file_uploader("كميات منفذة", type=["xlsx", "pdf", "txt"], key="ds-exec")
    certificate = st.file_uploader("مستخلص ختامي", type=["xlsx", "pdf"], key="ds-cert")
    prices = st.file_uploader("أسعار ومواصفات معتمدة", type=["xlsx", "pdf", "txt"], key="ds-price")
    if st.button("إضافة المشروع إلى الأرشيف"):
        try:
            record = add_project(
                artifact,
                project_name=name,
                uploads={
                    "info": _uploads(infos),
                    "drawing": _uploads(drawings),
                    "design": _uploads(designs),
                    "spec": _uploads(specs),
                    "boq": _uploads(boq),
                    "executed": _uploads(executed),
                    "certificate": _uploads(certificate),
                    "prices": _uploads(prices),
                },
            )
            st.success(
                f"أُضيف {record.project_name}. التسميات غير معتمدة. إعادة التدريب: لا."
            )
            if record.duplicate_of:
                st.warning(f"قد يكون مكرراً للمشروع {record.duplicate_of}.")
        except EstimatorError as exc:
            st.error(str(exc))
    projects = list_projects(artifact)
    if projects:
        _table(
            ("الرمز", "الاسم", "مكتمل", "تسميات معتمدة", "مكرر"),
            [
                (
                    item.project_id,
                    item.project_name,
                    "نعم" if item.completeness.get("complete_for_archive") else "لا",
                    "نعم" if item.labels_approved else "لا",
                    item.duplicate_of or "—",
                )
                for item in projects
            ],
        )
        chosen = st.selectbox("مشروع لاعتماد تسمياته", [item.project_id for item in projects])
        reason = st.text_input("سبب اعتماد أو سحب تسميات التدريب", key="ds-reason")
        cols = st.columns(2)
        if cols[0].button("اعتماد التسميات للتدريب"):
            try:
                approve_labels(artifact, chosen, reason=reason, approve=True)
                st.success("اعتُمدت التسميات. لن يبدأ التدريب من تلقاء نفسه.")
                st.rerun()
            except EstimatorError as exc:
                st.error(str(exc))
        if cols[1].button("سحب اعتماد التسميات"):
            try:
                approve_labels(artifact, chosen, reason=reason, approve=False)
                st.rerun()
            except EstimatorError as exc:
                st.error(str(exc))


def _boq(estimate_now: Estimate) -> None:
    import streamlit as st

    st.subheader("جدول الكميات المتوقع")
    st.markdown(
        "<div class='source-legend'>"
        "<span class='dyar-badge badge-eng'>قياس هندسي موثّق</span>"
        "<span class='dyar-badge badge-ml'>تنبؤ نموذج</span>"
        "<span class='dyar-badge badge-hist'>تقدير تاريخي</span>"
        "<span class='dyar-badge badge-unresolved'>قيمة غير محلولة</span>"
        "</div>",
        unsafe_allow_html=True,
    )
    _totals(estimate_now)
    required = [line for line in estimate_now.lines if line.inclusion == "required"]
    _lines_table(required)
    others = [line for line in estimate_now.lines if line.inclusion != "required"]
    if others:
        st.markdown("#### بنود خارج الإجمالي")
        _lines_table(others)


def _certificate(estimate_now: Estimate) -> None:
    import streamlit as st

    st.subheader("المستخلص المتوقع")
    st.warning(estimate_now.banner)
    _totals(estimate_now)
    _pairs(
        [
            ("الدفعات الفعلية", "غير معروف"),
            ("الخصومات", "غير معروف"),
            ("التغييرات", "غير معروف"),
        ]
    )
    _lines_table([line for line in estimate_now.lines if line.inclusion == "required"])
    st.caption(estimate_now.banner)


def _review(artifact: Path, estimate_now: Estimate) -> None:
    import streamlit as st

    st.subheader("المراجعة والتصحيح")
    st.write("كل تصحيح يُحفظ في سجل خاص لا يُمحى. التراجع يضيف سطراً جديداً.")
    flash = st.session_state.pop("review_flash", None)
    if flash:
        st.success(flash)
    directory = run_directory(artifact, estimate_now.run_id)
    base = open_run(artifact, estimate_now.run_id)
    options = {
        f"{line.line_id} · {line.description[:60]}": line.line_id for line in estimate_now.lines
    }
    if options:
        label = st.selectbox("البند", list(options))
        line = next(item for item in estimate_now.lines if item.line_id == options[label])
        field = st.selectbox(
            "الحقل",
            (
                "quantity",
                "unit_rate",
                "material_cost",
                "labor_cost",
                "description",
                "unit",
                "inclusion",
            ),
            format_func=lambda key: {
                "quantity": "الكمية",
                "unit_rate": "سعر الوحدة",
                "material_cost": "تكلفة الخامات للوحدة",
                "labor_cost": "تكلفة المصنعية للوحدة",
                "description": "البيان",
                "unit": "الوحدة",
                "inclusion": "حالة البند",
            }[key],
        )
        raw = st.text_input("القيمة الجديدة (اتركها فارغة إن كانت غير معروفة)")
        reason = st.text_input("سبب التصحيح")
        split = st.checkbox("اجعل سعر الوحدة = تكلفة الخامات + تكلفة المصنعية")
        if st.button("حفظ التصحيح"):
            try:
                value: object = raw
                if field in {"quantity", "unit_rate", "material_cost", "labor_cost"}:
                    parsed = parse_optional_number(raw, field_ar="القيمة الجديدة")
                    value = None if parsed is None else format(parsed, "f")
                record(
                    directory,
                    _base(artifact, estimate_now.run_id),
                    action="correct",
                    reason=reason,
                    line_id=line.line_id,
                    field=field,
                    new=value,
                )
                if split and line.material_cost is not None and line.labor_cost is not None:
                    record(
                        directory,
                        _base(artifact, estimate_now.run_id),
                        action="correct",
                        reason=reason,
                        line_id=line.line_id,
                        field="unit_rate",
                        new=format(line.material_cost + line.labor_cost, "f"),
                    )
                refresh_workbooks(artifact, estimate_now.run_id)
                st.session_state["review_flash"] = "حُفظ التصحيح وأُعيد الحساب."
                st.rerun()
            except EstimatorError as exc:
                st.error(str(exc))
        if st.button("استبعاد هذا البند"):
            try:
                record(
                    directory,
                    _base(artifact, estimate_now.run_id),
                    action="exclude",
                    reason=reason or "استبعاد أثناء المراجعة",
                    line_id=line.line_id,
                )
                refresh_workbooks(artifact, estimate_now.run_id)
                st.rerun()
            except EstimatorError as exc:
                st.error(str(exc))
    if st.button("التراجع عن آخر تصحيح"):
        try:
            record(
                directory,
                _base(artifact, estimate_now.run_id),
                action="undo",
                reason="تراجع",
            )
            refresh_workbooks(artifact, estimate_now.run_id)
            st.rerun()
        except EstimatorError as exc:
            st.error(str(exc))
    st.markdown("#### إضافة بند")
    new_desc = st.text_input("بيان البند الجديد")
    new_unit = st.text_input("وحدة البند الجديد")
    new_qty = st.text_input("كمية البند الجديد")
    new_rate = st.text_input("سعر البند الجديد")
    add_reason = st.text_input("سبب الإضافة")
    if st.button("إضافة البند"):
        try:
            qty = parse_optional_number(new_qty, field_ar="كمية البند الجديد")
            rate = parse_optional_number(new_rate, field_ar="سعر البند الجديد")
            record(
                directory,
                _base(artifact, estimate_now.run_id),
                action="add",
                reason=add_reason,
                new={
                    "description": new_desc,
                    "unit": new_unit,
                    "quantity": None if qty is None else format(qty, "f"),
                    "unit_rate": None if rate is None else format(rate, "f"),
                },
            )
            refresh_workbooks(artifact, estimate_now.run_id)
            st.rerun()
        except EstimatorError as exc:
            st.error(str(exc))
    approval = load_approval(directory)
    st.markdown("#### اعتماد التصحيحات للتدريب")
    st.write(
        "التصحيحات لا تُستخدم كتدريب إلا باعتماد صريح. الحالة الحالية: "
        + ("معتمدة" if approval.approved else "غير معتمدة")
    )
    approve_reason = st.text_input("سبب الاعتماد أو سحبه")
    cols = st.columns(2)
    if cols[0].button("اعتماد للتدريب"):
        try:
            record(
                directory,
                _base(artifact, estimate_now.run_id),
                action="approve_training",
                reason=approve_reason,
            )
            st.rerun()
        except EstimatorError as exc:
            st.error(str(exc))
    if cols[1].button("سحب الاعتماد"):
        try:
            record(
                directory,
                _base(artifact, estimate_now.run_id),
                action="revoke_training",
                reason=approve_reason,
            )
            st.rerun()
        except EstimatorError as exc:
            st.error(str(exc))
    st.markdown("#### سجل التصحيحات")
    history = load_history(directory)
    _table(
        ("الترتيب", "الوقت", "الإجراء", "البند", "الحقل", "السبب"),
        [
            (
                str(event.seq),
                event.at,
                event.action,
                event.line_id or "—",
                event.field or "—",
                event.reason,
            )
            for event in history
        ],
        numeric={0},
    )
    _ = base


def _downloads(artifact: Path, estimate_now: Estimate) -> None:
    import streamlit as st

    st.subheader("تنزيل ملفات إكسل")
    directory = run_directory(artifact, estimate_now.run_id)
    refresh_workbooks(artifact, estimate_now.run_id)
    try:
        from dyar_ai_engine.estimator.corrections import load_approval
        from dyar_ai_engine.estimator.exports import (
            export_canonical_review,
            write_approved_corrections,
        )

        export_canonical_review(artifact, directory)
        if load_approval(directory).approved:
            write_approved_corrections(estimate_now, directory)
    except Exception:
        pass
    for label, name in (
        ("جدول الكميات", BOQ_NAME),
        ("المستخلص المتوقع", CERTIFICATE_NAME),
        ("تدقيق الحساب", AUDIT_NAME),
        ("مراجعة البنود", CANONICAL_NAME),
        ("التصحيحات المعتمدة", CORRECTIONS_NAME),
    ):
        path = directory / name
        if path.is_file():
            st.download_button(label, data=path.read_bytes(), file_name=name, key=name)
    comparison = directory / COMPARISON_NAME
    if comparison.is_file():
        st.download_button(
            "مقارنة التقييم",
            data=comparison.read_bytes(),
            file_name=COMPARISON_NAME,
            key=COMPARISON_NAME,
        )
    else:
        st.caption("ملف المقارنة يُنشأ للتقييم فقط، وليس لتقدير مشروع جديد.")


def _model(artifact: Path, estimate_now: Estimate | None) -> None:
    import streamlit as st

    st.subheader("معلومات النموذج والتقييم")
    try:
        strategy = load_strategy(artifact)
        version = strategy.data_version
        st.write(strategy.config.description_ar)
    except EstimatorError as exc:
        st.error(str(exc))
        version = DEFAULT_DATA_VERSION
        strategy = None
    rows = [
        ("الاستراتيجية الحالية", strategy.config.name if strategy else "غير معروفة"),
        ("إصدار الاستراتيجية", strategy.config.version if strategy else "—"),
        ("إصدار البيانات", labels.data_version(version)),
        ("رمز إصدار البيانات", version),
    ]
    if estimate_now is not None:
        rows.extend(
            [
                ("استراتيجية هذا التشغيل", estimate_now.strategy.name),
                ("إصدار بيانات هذا التشغيل", estimate_now.strategy.data_version),
                ("بصمة الإعداد", estimate_now.strategy.config_sha256[:12]),
            ]
        )
    _pairs(rows)
    st.markdown("#### نتائج التقييم المحفوظة")
    shown = False
    frozen = _frozen_metrics()
    if frozen:
        shown = True
        st.markdown("**تقييم eval-2 المعتمد (مشروعات التطوير، القاعدة contracted)**")
        _pairs(
            [
                ("الدقة المطلوبة", _metric(frozen.get("precision"))),
                ("الاستدعاء المطلوب", _metric(frozen.get("recall"))),
                ("F1 المطلوب", _metric(frozen.get("f1"))),
                ("خطأ الكمية", _metric(frozen.get("quantity_error"))),
                ("خطأ التكلفة", _metric(frozen.get("cost_error"))),
                ("الاستراتيجية", str(frozen.get("default") or "v1sel_median")),
            ]
        )
        st.caption(
            "أرقام الكمية 0.5356 والتكلفة 0.6756 نُشرت قبل استبعاد بنود القالب غير المستخدمة، "
            "وليست قياس هذا التشغيل."
        )
    for title, path in (
        ("تقييم الإصدار 3", artifact / "mvp" / "evaluation-v3" / "lopo.json"),
        ("تقييم الإصدار 2 الموثّق", artifact / "mvp" / "phase7c" / "lopo.json"),
    ):
        metrics = _metrics(path)
        if metrics is None:
            continue
        shown = True
        st.markdown(f"**{title}**")
        _pairs(
            [
                ("الدقة", _metric(metrics.get("precision"))),
                ("الاستدعاء", _metric(metrics.get("recall"))),
                ("F1", _metric(metrics.get("f1"))),
                ("خطأ الكمية WAPE", _metric(metrics.get("quantity_wape"))),
            ]
        )
    if not shown:
        st.info("لا توجد نتائج تقييم محفوظة على هذا الجهاز.")
    st.caption(
        "الأرقام أعلاه مقاسة على مشروعات التطوير فقط. المشروع المحجوز لا يُستخدم هنا."
    )
    st.markdown("#### سلامة التقييم")
    st.write(
        "نتيجة المشروع التاسع التاريخية محفوظة ولا يُعاد التدريب أو الضبط عليها. "
        "التقييم التالي يتطلب مشروعاً جديداً غير مرئي. لا تُعلن دقة أعلى بدون تقييم."
    )
    st.markdown("#### تبديل النموذج لاحقاً")
    st.write(
        "ضع ملف الإعداد في مجلد الاستراتيجية داخل جذر النماذج، أو حدّد DYAR_STRATEGY_CONFIG. "
        "لا حاجة لتغيير شاشات التطبيق."
    )


def _frozen_metrics() -> dict[str, object] | None:
    path = Path(__file__).resolve().parents[1] / "release" / "eval2_metrics.json"
    if not path.is_file():
        return None
    payload = json.loads(path.read_text(encoding="utf-8"))
    return payload if isinstance(payload, dict) else None


def _metrics(path: Path) -> dict[str, object] | None:
    if not path.is_file():
        return None
    payload = json.loads(path.read_text(encoding="utf-8"))
    macro = payload.get("macro") or {}
    found = macro.get("v1sel_median") or macro.get("v1sel_v2qty")
    return found if isinstance(found, dict) else None


def _metric(value: object) -> str:
    if value is None:
        return "غير معروف"
    return format(Decimal(str(value)), "f")


def _category_status(item) -> str:
    if item.complete:
        return "مكتمل"
    if not item.totals_complete:
        return "إجمالي جزئي"
    if item.split_missing_items:
        return "الإجمالي معروف · التقسيم غير معروف"
    return "الإجمالي معروف · يحتاج مراجعة"


def _totals(estimate_now: Estimate) -> None:
    totals = estimate_now.totals
    label = "إجمالي المشروع" if totals.complete else "إجمالي جزئي"
    badge = "badge-ok" if totals.complete else "badge-partial"
    state = "مكتمل" if totals.complete else "جزئي"
    import streamlit as st

    st.markdown(
        f"<span class='dyar-badge {badge}'>الإجمالي {state}</span>",
        unsafe_allow_html=True,
    )
    cards = (
        (label, labels.number(totals.project_total, money=True)),
        ("البنود المطلوبة", str(totals.required_items)),
        ("بنود لها إجمالي", str(totals.priced_items)),
        ("بنود بلا إجمالي", str(totals.unresolved_items)),
    )
    body = "".join(
        "<div class='card'><div class='label'>"
        + html.escape(title)
        + "</div><div class='value'>"
        + html.escape(value)
        + "</div></div>"
        for title, value in cards
    )
    st.markdown(f"<div class='cards'>{body}</div>", unsafe_allow_html=True)
    _pairs(
        [
            ("إجمالي الخامات المعروف", labels.number(totals.material_total, money=True)),
            ("إجمالي المصنعية المعروف", labels.number(totals.labor_total, money=True)),
        ]
    )
    st.caption(
        "عمود «بنود غير مكتملة» يعدّ البنود التي ينقصها إجمالي أو تحتاج مراجعة. "
        "«مكتمل» لا يظهر إلا إذا عُرف إجمالي كل بند وتقسيم الخامات والمصنعية."
    )
    _table(
        (
            "الفئة",
            "الإجمالي المسعّر",
            "لها إجمالي",
            "بنود غير مكتملة",
            "تقسيم غير معروف",
            "الحالة",
        ),
        [
            (
                labels.family(item.category),
                labels.number(item.priced_total, money=True),
                str(item.priced_items),
                str(item.incomplete_items),
                str(item.split_missing_items),
                _category_status(item),
            )
            for item in totals.categories
        ],
        numeric={1, 2, 3, 4},
    )


def _lines_table(lines) -> None:
    _table(
        (
            "م",
            "البيان",
            "الفئة",
            "الوحدة",
            "الكمية",
            "خامات الوحدة",
            "مصنعية الوحدة",
            "سعر الوحدة",
            "قيمة البند",
            "المصدر",
            "نوع المصدر",
            "الدليل",
            "المراجعة",
        ),
        [
            (
                line.line_id,
                line.description,
                labels.family(line.category),
                labels.unit(line.unit),
                labels.number(line.quantity),
                labels.number(line.material_cost, money=True),
                labels.number(line.labor_cost, money=True),
                labels.number(line.unit_rate, money=True),
                labels.number(line.line_value, money=True),
                labels.method(line.quantity_method),
                labels.source_kind(line.quantity_method, line.review_status),
                labels.evidence_text(line.evidence),
                labels.review(line.review_status),
            )
            for line in lines
        ],
        numeric={4, 5, 6, 7, 8},
    )


def _pairs(rows: list[tuple[str, str]]) -> None:
    import streamlit as st

    body = "".join(
        f"<div class='pair'><dt>{html.escape(label)}</dt>"
        f"<dd>{html.escape(value)}</dd></div>"
        for label, value in rows
    )
    st.markdown(f"<dl class='pairs'>{body}</dl>", unsafe_allow_html=True)


def _table(
    headers: tuple[str, ...],
    rows: list[tuple[str, ...]],
    numeric: set[int] | None = None,
) -> None:
    import streamlit as st

    numeric = numeric or set()
    head = "".join(
        f"<th class='{'num' if index in numeric else ''}'>{html.escape(title)}</th>"
        for index, title in enumerate(headers)
    )
    body = []
    if not rows:
        body.append(f"<tr><td colspan='{len(headers)}'>لا توجد بيانات</td></tr>")
    for row in rows:
        cells = "".join(
            (
                f"<td class='{'num' if index in numeric else ''}' "
                f"dir='{'ltr' if index in numeric else 'rtl'}'>"
                f"{html.escape(value)}</td>"
            )
            for index, value in enumerate(row)
        )
        body.append(f"<tr>{cells}</tr>")
    st.markdown(
        "<div class='table-wrap'><table class='dyar'><thead><tr>"
        + head
        + "</tr></thead><tbody>"
        + "".join(body)
        + "</tbody></table></div>",
        unsafe_allow_html=True,
    )


def _uploads(files) -> list[Upload]:
    if files is None:
        return []
    items = files if isinstance(files, list) else [files]
    return [Upload(name=item.name, data=item.getvalue()) for item in items if item is not None]


def _first_design_path(artifact: Path, designs: list[Upload]) -> Path | None:
    if not designs:
        return None
    folder = artifact / "estimates" / ".preview"
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    path = folder / f"design-{os.getpid()}.pdf"
    path.write_bytes(designs[0].data)
    path.chmod(0o600)
    return path


def _base(artifact: Path, run_id: str) -> Estimate:
    from dyar_ai_engine.estimator.types import Estimate as EstimateModel

    path = run_directory(artifact, run_id) / "estimate.json"
    return EstimateModel.model_validate_json(path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    render()
