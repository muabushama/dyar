"""DYAR visual theme for the estimator. Tokens match the ERP stylesheet."""

from __future__ import annotations

import base64
from functools import lru_cache
from pathlib import Path

STATIC = Path(__file__).resolve().parent / "static"

_FONTS = (
    ("IBM Plex Sans Arabic", "ibm-plex-sans-arabic-arabic-400-normal.woff2", 400),
    ("IBM Plex Sans Arabic", "ibm-plex-sans-arabic-arabic-600-normal.woff2", 600),
    ("IBM Plex Sans Arabic", "ibm-plex-sans-arabic-latin-400-normal.woff2", 400),
    ("IBM Plex Mono", "ibm-plex-mono-latin-400-normal.woff2", 400),
    ("IBM Plex Mono", "ibm-plex-mono-latin-500-normal.woff2", 500),
    ("Inter", "inter-latin-400-normal.woff2", 400),
    ("Inter", "inter-latin-600-normal.woff2", 600),
)


@lru_cache(maxsize=1)
def logo_data_uri() -> str:
    raw = (STATIC / "dyar-logo.jpg").read_bytes()
    return "data:image/jpeg;base64," + base64.b64encode(raw).decode("ascii")


def stylesheet(theme: str) -> str:
    dark = theme == "dark"
    faces = []
    for family, filename, weight in _FONTS:
        payload = base64.b64encode((STATIC / "fonts" / filename).read_bytes()).decode("ascii")
        faces.append(
            "@font-face{font-family:'"
            + family
            + "';font-style:normal;font-weight:"
            + str(weight)
            + ";font-display:swap;src:url(data:font/woff2;base64,"
            + payload
            + ") format('woff2');}"
        )
    tokens = _DARK if dark else _LIGHT
    return "<style>" + "".join(faces) + tokens + _RULES + "</style>"


_LIGHT = """
:root, .stApp {
  --bg:#f5f6f8; --on-bg:#182230; --surface:#ffffff; --subtle:#f0f2f5;
  --muted:#5d6b7a; --outline:#d0d5dd; --primary:#182230; --on-primary:#ffffff;
  --container:#ffedeb; --on-container:#680011; --accent:#c8102e; --on-accent:#ffffff;
  --control-bg:#ffffff; --control-text:#182230; --control-border:#475467;
  --success:#067647; --success-bg:#ecfdf3; --warning:#b54708; --warning-bg:#fffbeb;
  --danger:#b42318; --danger-bg:#fef3f2; --sidebar:#121417; --on-sidebar:#ffffff;
  --sidebar-muted:#98a2b3; --sidebar-active:#2d161b; --shadow:0 1px 2px rgb(16 24 40 / .05);
}
"""

_DARK = """
:root, .stApp {
  --bg:#111318; --on-bg:#f1f5f9; --surface:#1b1e25; --subtle:#22262e;
  --muted:#a8b2c1; --outline:#4a5160; --primary:#f1f5f9; --on-primary:#111318;
  --container:#3a1a20; --on-container:#ffc7cd; --accent:#c8102e; --on-accent:#ffffff;
  --control-bg:#22262e; --control-text:#f1f5f9; --control-border:#c5cdd8;
  --success:#5ee9b5; --success-bg:#123226; --warning:#f6c177; --warning-bg:#3a2a12;
  --danger:#f7a8a2; --danger-bg:#3f1a1a; --sidebar:#121417; --on-sidebar:#ffffff;
  --sidebar-muted:#98a2b3; --sidebar-active:#2d161b; --shadow:0 1px 2px rgb(0 0 0 / .4);
}
"""

_RULES = """
html, body, .stApp, [data-testid="stAppViewContainer"] {
  direction: rtl; text-align: right; background: var(--bg); color: var(--on-bg);
  font-family: "IBM Plex Sans Arabic", Inter, sans-serif;
}
[data-testid="stDeployButton"],
[data-testid="stMainMenu"],
button[aria-label="Main menu"],
#MainMenu { display: none !important; }
[data-testid="stToolbar"] { pointer-events: none; background: transparent; }
[data-testid="stExpandSidebarButton"] { pointer-events: auto; }
[data-testid="stHeader"] { background: transparent; pointer-events: none; }
button[aria-label="Collapse sidebar"] { pointer-events: auto; }
[data-testid="stExpandSidebarButton"] {
  position: fixed; top: 8px; inset-inline-end: 8px; z-index: 400;
  width: 40px; height: 40px;
}
[data-testid="stSidebarCollapsedControl"] {
  display: flex; position: fixed; top: 8px; inset-inline-start: 8px; z-index: 200;
}
[data-testid="stSidebar"] {
  background: var(--sidebar); color: var(--on-sidebar); border-left: 1px solid #2a2d37;
}
[data-testid="stSidebar"] * { color: var(--on-sidebar); }
[data-testid="stSidebar"] .stCaption,
[data-testid="stSidebar"] small { color: var(--sidebar-muted); }
.block-container { padding-top: 1.2rem; max-width: 1280px; }
h1, h2, h3 { font-family: "IBM Plex Sans Arabic", Inter, sans-serif; letter-spacing: -0.2px; }
.dyar-header {
  display: flex; align-items: center; gap: 16px; background: var(--surface);
  border: 1px solid var(--outline); border-radius: 16px; padding: 16px 20px;
  box-shadow: var(--shadow); margin-bottom: 16px;
}
.dyar-header img {
  width: 48px; height: 48px; object-fit: contain; border-radius: 8px; background: #fff;
}
.dyar-header h1 { margin: 0; font-size: 24px; line-height: 32px; color: var(--on-bg); }
.dyar-header p { margin: 0; color: var(--muted); font-size: 13px; }
.dyar-badge {
  display: inline-flex; align-items: center; min-height: 32px; padding: 4px 10px;
  border-radius: 9999px; font-size: 12px; font-weight: 600; margin-inline-start: 8px;
}
.badge-warn { background: var(--warning-bg); color: var(--warning); }
.badge-ok { background: var(--success-bg); color: var(--success); }
.badge-partial { background: var(--container); color: var(--on-container); }
.badge-eng { background: #ecfdf3; color: #067647; }
.badge-ml { background: #eff8ff; color: #175cd3; }
.badge-hist { background: #f8f9fc; color: #344054; }
.badge-unresolved { background: var(--danger-bg); color: var(--danger); }
.source-legend { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0 16px; }
.cards {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px; margin: 8px 0 16px;
}
.card {
  background: var(--surface); border: 1px solid var(--outline); border-radius: 12px;
  padding: 16px; min-height: 96px; box-shadow: var(--shadow);
}
.card .label { color: var(--muted); font-size: 12px; font-weight: 600; }
.card .value {
  margin-top: 8px; font-family: "IBM Plex Mono", ui-monospace, monospace;
  font-size: 20px; direction: ltr; text-align: left; white-space: nowrap;
  font-variant-numeric: tabular-nums; color: var(--on-bg);
}
.pairs { display: grid; gap: 8px; margin: 0 0 16px; }
.pair {
  display: grid; grid-template-columns: 220px 1fr; gap: 12px; align-items: baseline;
  background: var(--surface); border: 1px solid var(--outline);
  border-radius: 8px; padding: 8px 12px;
}
.pair dt { font-size: 13px; color: var(--muted); }
.pair dd { margin: 0; font-size: 14px; color: var(--on-bg); }
.table-wrap {
  overflow-x: auto; margin: 8px 0 16px; border: 1px solid var(--outline);
  border-radius: 12px; background: var(--surface);
}
table.dyar { width: 100%; border-collapse: collapse; font-size: 14px; }
table.dyar th, table.dyar td {
  border-bottom: 1px solid var(--outline); padding: 8px 12px;
  text-align: right; vertical-align: top;
  color: var(--on-bg);
}
table.dyar th.num, table.dyar td.num {
  direction: ltr; text-align: left; font-family: "IBM Plex Mono", ui-monospace, monospace;
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
table.dyar th {
  background: var(--primary); color: var(--on-primary); position: sticky; top: 0; z-index: 1;
}
table.dyar th.num { color: var(--on-primary); }
.step {
  background: var(--surface); border: 1px solid var(--outline); border-radius: 12px;
  padding: 12px 16px; margin-bottom: 12px;
}
.step strong { color: var(--accent); }
div.stButton > button {
  min-height: 40px; border-radius: 8px; background: var(--accent); color: var(--on-accent);
  border: 0; font-weight: 600;
}
div.stButton > button:hover { background: #92001c; color: #fff; }
[data-testid="stFileUploader"] {
  background: var(--subtle); border-radius: 12px; padding: 8px; max-width: 100%;
}
[data-testid="stFileUploaderDropzoneInstructions"],
[data-testid="stFileUploader"] small { display: none; }
[data-testid="stFileUploaderDropzone"] {
  background: var(--control-bg); border: 1px solid var(--control-border);
}
[data-testid="stFileUploaderDropzone"] button {
  background: var(--control-bg) !important;
  color: var(--control-text) !important;
  border: 1px solid var(--control-border) !important;
  min-height: 40px;
}
[data-testid="stFileUploaderDropzone"] button p { font-size: 0; color: var(--control-text); }
[data-testid="stFileUploaderDropzone"] button p::after {
  content: "اختيار ملف";
  font-size: 14px;
  color: var(--control-text);
  font-family: "IBM Plex Sans Arabic", Inter, sans-serif;
}
[data-testid="stTextInputRootElement"],
[data-testid="stSelectbox"] > div,
[data-testid="stNumberInput"] input,
[data-testid="stTextInput"] input,
[data-testid="stSidebar"] input {
  background: var(--control-bg) !important;
  color: var(--control-text) !important;
  border: 1px solid var(--control-border) !important;
}
[data-testid="stSelectbox"] [role="group"] {
  background: var(--control-bg) !important;
  border: 1px solid var(--control-border) !important;
}
[data-testid="stSidebar"] input,
[data-testid="stSidebar"] [role="group"],
[data-testid="stSidebar"] [data-testid="stTextInputRootElement"] {
  background: #22262e !important;
  color: #f1f5f9 !important;
  border-color: #c5cdd8 !important;
}
[data-testid="stFileUploader"] [data-testid="stIconMaterial"] { display: none; }
[data-testid="stFileUploader"]::after {
  content: "اسحب الملف إلى هنا أو اختره. الحد 200 ميجابايت.";
  display: block; margin-top: 8px; color: var(--muted); font-size: 13px;
}
button[aria-label="Expand sidebar"],
button[title="Expand sidebar"] {
  position: fixed; top: 8px; inset-inline-end: 8px; z-index: 300;
}
@media (max-width: 800px) {
  section[data-testid="stSidebar"] { z-index: 100; }
  [data-testid="stMain"],
  [data-testid="stAppViewContainer"] > .main {
    width: 100% !important; margin: 0 !important;
  }
  .block-container { max-width: 100%; padding-inline: 12px; box-sizing: border-box; }
  .cards { grid-template-columns: 1fr; }
  .pair { grid-template-columns: 1fr; }
  .dyar-header { align-items: flex-start; max-width: 100%; overflow: hidden; }
  .dyar-header h1 { font-size: 20px; line-height: 28px; }
  [data-testid="stTextInput"], [data-testid="stFileUploader"] { max-width: 100%; }
}
"""
