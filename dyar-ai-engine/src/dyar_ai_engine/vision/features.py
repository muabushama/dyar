"""CPU caption features. No brands, hidden installs, or invented dimensions."""

from __future__ import annotations

import re

from dyar_ai_engine.provenance import ObservationKind
from dyar_ai_engine.vision.types import DesignFeature, FeatureFamily, RenderView

_BRANDS = re.compile(r"\b(?:acme|brand|ماركة)\b", re.IGNORECASE)
_DIMENSION = re.compile(r"\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?(?:\s*(?:mm|cm|m))?")
_HIDDEN = (
    "waterproof",
    "waterproofing",
    "insulation",
    "membrane",
    "concealed",
    "hidden install",
    "backing",
    "vapor",
)

_RULES: tuple[tuple[FeatureFamily, tuple[str, ...], str], ...] = (
    ("floor_finish", ("oak floor", "parquet", "floor finish", "أرضية"), "oak"),
    ("wall_finish", ("marble wall", "painted wall", "wallpaper", "حائط رخام"), "marble"),
    ("decorative_panel", ("decorative panel", "wall panel", "بانو"), "panel"),
    ("wall_molding", ("wall molding", "wall moulding", "cornice", "إطار"), "molding"),
    ("gypsum_board", ("gypsum board", "gypsum", "جبس بورد"), "gypsum board"),
    ("ceiling_design", ("ceiling design", "ceiling", "سقف"), "ceiling"),
    ("lighting_type", ("downlight", "spotlight", "pendant", "إنارة"), "downlight"),
    ("mirror", ("mirror", "مرآة"), "mirror"),
    ("door", ("door", "باب"), "door"),
    ("furniture", ("sofa", "bed", "chair", "table", "كنبة", "سرير"), "furniture"),
    ("builtin_carpentry", ("builtin carpentry", "built-in", "tv unit", "wardrobe"), "carpentry"),
    ("bathroom_fixture", ("washbasin", "lavatory", "toilet", "bathtub", "مغسلة"), "fixture"),
    ("kitchen_cabinet", ("kitchen cabinet", "kitchen cabinets", "خزانة مطبخ"), "cabinet"),
    ("glass_partition", ("glass partition", "glass wall", "فاصل زجاج"), "glass"),
)


def features_from_views(views: list[RenderView], *, source_uri: str) -> list[DesignFeature]:
    drafts: list[DesignFeature] = []
    index = 0
    for view in views:
        if view.duplicate_of is not None:
            continue
        cleaned = _clean_caption(view.caption_text)
        for family, tokens, appearance in _RULES:
            if not any(_contains(cleaned, token) for token in tokens):
                continue
            in_scope = None
            drafts.append(
                DesignFeature(
                    feature_id=f"feat-{index}",
                    room_key=view.room_key,
                    family=family,
                    appearance=appearance,
                    appearance_status="visible",
                    spec_status="unverified",
                    in_contract_scope=in_scope,
                    kind=ObservationKind.MEASURED,
                    uncertainty="medium",
                    evidence=[
                        f"caption page={view.page_index}",
                        f"view={view.view_id}",
                    ],
                    view_ids=[view.view_id],
                    review_status="unreviewed",
                    source_uri=source_uri,
                )
            )
            index += 1
    return drafts


def _clean_caption(text: str) -> str:
    stripped = _BRANDS.sub(" ", text)
    stripped = _DIMENSION.sub(" ", stripped)
    return " ".join(stripped.casefold().split())


def _contains(blob: str, token: str) -> bool:
    needle = token.casefold()
    if any(ord(char) > 127 for char in needle):
        return needle in blob
    return re.search(rf"(?<!\w){re.escape(needle)}(?!\w)", blob) is not None


def caption_mentions_hidden_install(text: str) -> bool:
    cleaned = _clean_caption(text)
    return any(_contains(cleaned, token) for token in _HIDDEN)
