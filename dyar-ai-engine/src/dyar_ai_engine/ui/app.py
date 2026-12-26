"""Streamlit scaffold. Does not load real project data."""

from __future__ import annotations

from dyar_ai_engine.constants import PHASE, __version__
from dyar_ai_engine.parts import ENGINE_PARTS


def render() -> None:
    import streamlit as st

    st.set_page_config(page_title="DYAR AI Engine", layout="wide")
    st.title("DYAR AI Engine")
    st.caption(f"Phase {PHASE} · v{__version__} · synthetic UI only")
    st.warning("Model training is disabled. Drive ingest is CLI-only. No ERP connection.")
    st.subheader("Hybrid parts")
    for index, name in enumerate(ENGINE_PARTS, start=1):
        st.write(f"{index:02d}. `{name}`")


if __name__ == "__main__":
    render()
