"""Arabic labels for codes the estimator stores. Unknown codes stay readable."""

from __future__ import annotations

from decimal import Decimal

FAMILIES = {
    "ceramic_tile": "سيراميك",
    "cladding": "تجاليد",
    "door": "أبواب",
    "electrical": "كهرباء",
    "gypsum_board": "جبس بورد",
    "gypsum_ceiling": "أسقف معلقة",
    "kitchen": "مطبخ",
    "lighting": "إنارة",
    "marble": "رخام",
    "masonry": "مباني",
    "opening": "فتحات",
    "paint": "دهانات",
    "paint_oil": "دهان زيتي",
    "paint_plastic": "دهان بلاستيك",
    "parquet": "باركيه",
    "paving": "رصف",
    "plaster": "محارة",
    "plumbing": "سباكة",
    "porcelain_tile": "بورسلين",
    "sanitary": "أدوات صحية",
    "skirting": "وزرات",
    "wallpaper": "ورق حائط",
    "waterproofing": "عزل",
    "window": "شبابيك",
    "other": "بنود أخرى",
}

UNITS = {
    "m2": "م²",
    "m3": "م³",
    "lm": "م.ط",
    "pcs": "عدد",
    "ls": "مقطوعية",
    "مقط": "مقطوعية",
    "مط": "مقطوعية",
    "unknown": "غير محددة",
    "": "غير محددة",
}

METHODS = {
    "verified_measurement": "قياس موثّق",
    "engineering_calculation": "حساب هندسي",
    "historical_retrieval": "من مشروعات سابقة",
    "qty_per_area": "نسبة إلى المساحة",
    "qty_per_room": "حسب عدد الغرف",
    "similar_project": "من مشروع مشابه",
    "knn": "متوسط أقرب المشروعات",
    "trained_model": "نموذج مدرّب",
    "manual": "تصحيح يدوي",
    "unknown": "غير معروفة",
}

RATE_SOURCES = {
    "approved_price_book": "دفتر أسعار معتمد",
    "historical_reference": "سعر مرجعي من مشروعات سابقة (غير مؤرخ)",
    "manual": "تصحيح يدوي",
    "unknown": "غير معروف",
}

INCLUSION = {
    "required": "مطلوب",
    "optional": "اختياري",
    "confirm": "يحتاج تأكيد",
    "unsupported": "غير مدعوم",
    "excluded": "مستبعد",
}

REVIEW = {
    "ok": "جاهز",
    "review": "يحتاج مراجعة",
    "unresolved": "غير مكتمل",
}

FLAGS = {
    "quantity_unknown": "الكمية غير معروفة",
    "quantity_from_history": "الكمية من مشروعات سابقة وليست قياساً",
    "quantity_from_ratio": "الكمية محسوبة بنسبة تقريبية",
    "rate_unknown": "سعر الوحدة غير معروف",
    "rate_undated": "السعر مرجعي وغير مؤرخ",
    "cost_split_incomplete": "تكلفة الخامات أو المصنعية غير مكتملة",
    "cost_exceeds_rate": "مجموع الخامات والمصنعية أكبر من سعر الوحدة",
    "quantity_varies_widely": "الكمية تختلف كثيراً بين المشروعات السابقة",
    "rate_varies_widely": "السعر يختلف كثيراً بين المشروعات السابقة",
    "unit_unclear": "الوحدة غير واضحة",
    "unit_lump_sum": "البند بمقطوعية ويحتاج مراجعة",
}

MISSING = {
    "2d_drawing": "مخطط ثنائي الأبعاد",
    "indoor_area_m2": "المساحة الداخلية",
    "outdoor_area_m2": "المساحة الخارجية",
    "roof_area_m2": "مساحة السطح",
    "property_type": "نوع العقار",
    "interior_design": "ملف التصميم الداخلي",
}

PROPERTY = {"villa": "فيلا", "apartment": "شقة"}

ROOMS = {
    "living": "معيشة / استقبال",
    "bedroom": "غرفة نوم",
    "bathroom": "حمام",
    "kitchen": "مطبخ",
    "corridor": "ممر",
    "terrace": "تراس",
    "dining": "سفرة",
    "reception": "استقبال",
}

FEATURES = {
    "floor_marble": "أرضية رخام",
    "floor_tile": "أرضية بلاط",
    "floor_parquet": "أرضية باركيه",
    "wall_paint": "حوائط دهان",
    "wall_paper": "ورق حائط",
    "wall_tile": "حوائط بلاط",
    "wall_marble": "حوائط رخام",
    "wall_panels": "تجاليد خشب",
    "moldings": "كرانيش",
    "gypsum_ceiling": "سقف معلق",
    "spotlights": "سبوتات",
    "chandelier": "نجفة",
    "door": "باب",
    "window": "شباك",
    "toilet": "مرحاض",
    "washbasin": "حوض",
    "shower": "دش",
    "bathtub": "بانيو",
    "kitchen_cabinets": "خزائن مطبخ",
    "wardrobe": "دولاب",
    "tv_unit": "وحدة تلفزيون",
}

DATA_VERSIONS = {
    "v2": "الإصدار 2 — الجداول الموثّقة قبل تصحيح أعمدة الكمية المتكررة",
    "v3": "الإصدار 3 — نفس المشروعات بعد تحديد عمود الكمية من الورقة",
}

ROLES = {
    "info": "بيانات المشروع",
    "drawing": "مخطط ثنائي الأبعاد",
    "design": "تصميم داخلي",
    "spec": "مواصفات",
    "price_book": "دفتر أسعار",
}


def family(code: str) -> str:
    return FAMILIES.get(code, code or "بنود أخرى")


def unit(code: str) -> str:
    return UNITS.get(code, code or "غير محددة")


SOURCE_KINDS = {
    "engineering": "قياس هندسي موثّق",
    "ml": "تنبؤ نموذج",
    "historical": "تقدير تاريخي",
    "unresolved": "قيمة غير محلولة",
}

_ENGINEERING = {"verified_measurement", "engineering_calculation"}
_ML = {"trained_model"}


def method(code: str) -> str:
    return METHODS.get(code, code or "غير معروفة")


def source_kind(quantity_method: str, review_status: str = "ok") -> str:
    if review_status == "unresolved" or quantity_method in {"", "unknown"}:
        return SOURCE_KINDS["unresolved"]
    if quantity_method in _ENGINEERING:
        return SOURCE_KINDS["engineering"]
    if quantity_method in _ML:
        return SOURCE_KINDS["ml"]
    return SOURCE_KINDS["historical"]


def evidence_text(items: list[str] | tuple[str, ...] | None) -> str:
    if not items:
        return "—"
    return "؛ ".join(str(item) for item in items if item) or "—"


def rate_source(code: str) -> str:
    return RATE_SOURCES.get(code, code or "غير معروف")


def inclusion(code: str) -> str:
    return INCLUSION.get(code, code)


def review(code: str) -> str:
    return REVIEW.get(code, code)


def flag(code: str) -> str:
    return FLAGS.get(code, code)


def missing(code: str) -> str:
    if code.startswith("area_conflict:"):
        kind = {"indoor": "الداخلية", "outdoor": "الخارجية", "roof": "السطح"}.get(
            code.split(":", 1)[1], code
        )
        return f"تعارض في المساحة {kind} بين الملفات"
    return MISSING.get(code, code)


def feature(code: str) -> str:
    return FEATURES.get(code, code)


def room(code: str) -> str:
    return ROOMS.get(code, code)


def data_version(code: str) -> str:
    return DATA_VERSIONS.get(code, f"إصدار البيانات {code}")


def number(value: Decimal | None, *, money: bool = False) -> str:
    if value is None:
        return "غير معروف"
    text = format(value, "f")
    if money and "." not in text:
        text = f"{text}.00"
    return text
