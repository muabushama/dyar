import json
import math
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from openpyxl import load_workbook
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject, NumberObject

from dyar_ai_engine.cli import main
from dyar_ai_engine.mvp.infer import InferenceContext
from dyar_ai_engine.mvp.predict import run_predict
from dyar_ai_engine.mvp.render_pages import (
    RenderDeck,
    RenderImage,
    find_design_deck,
    load_render_deck,
    rooms_from_label,
)
from dyar_ai_engine.mvp.retrieve import load_index
from dyar_ai_engine.mvp.select import select_items_v1, select_items_visual
from dyar_ai_engine.mvp.vision_compare import feature_quality, pick_pilot
from dyar_ai_engine.mvp.vision_semantic import (
    OPENCV_PROVIDER,
    PROBES,
    SEMANTIC_PROVIDER,
    LocalVlmClient,
    LocalVlmServer,
    ObservationCache,
    RenderObservation,
    VisionEvidence,
    observe_deck,
    summarize_opencv,
    summarize_semantic,
    validate_scores,
    yes_probability,
)
from dyar_ai_engine.vision.errors import RemoteVisionForbiddenError, VisionAdapterError

SHA = "a" * 64


def _image(value: int, size: int = 240) -> np.ndarray:
    image = np.full((size, size, 3), value, dtype=np.uint8)
    image[: size // 2] = 255 - value
    return image


def _xobject(writer: PdfWriter, image: np.ndarray, *, soft_mask: bool):
    stream = DecodedStreamObject()
    stream.set_data(image[:, :, ::-1].tobytes())
    stream[NameObject("/Type")] = NameObject("/XObject")
    stream[NameObject("/Subtype")] = NameObject("/Image")
    stream[NameObject("/Width")] = NumberObject(image.shape[1])
    stream[NameObject("/Height")] = NumberObject(image.shape[0])
    stream[NameObject("/ColorSpace")] = NameObject("/DeviceRGB")
    stream[NameObject("/BitsPerComponent")] = NumberObject(8)
    if soft_mask:
        mask = DecodedStreamObject()
        mask.set_data(bytes(image.shape[0] * image.shape[1]))
        mask[NameObject("/Type")] = NameObject("/XObject")
        mask[NameObject("/Subtype")] = NameObject("/Image")
        mask[NameObject("/Width")] = NumberObject(image.shape[1])
        mask[NameObject("/Height")] = NumberObject(image.shape[0])
        mask[NameObject("/ColorSpace")] = NameObject("/DeviceGray")
        mask[NameObject("/BitsPerComponent")] = NumberObject(8)
        stream[NameObject("/SMask")] = writer._add_object(mask)
    return writer._add_object(stream)


def _page(writer: PdfWriter, text: str, images: list[object]) -> None:
    page = writer.add_blank_page(width=400, height=300)
    font = DictionaryObject()
    font[NameObject("/Type")] = NameObject("/Font")
    font[NameObject("/Subtype")] = NameObject("/Type1")
    font[NameObject("/BaseFont")] = NameObject("/Helvetica")
    resources = DictionaryObject()
    resources[NameObject("/Font")] = DictionaryObject({NameObject("/F1"): font})
    resources[NameObject("/XObject")] = DictionaryObject(
        {NameObject(f"/Im{index}"): ref for index, ref in enumerate(images)}
    )
    page[NameObject("/Resources")] = resources
    content = DecodedStreamObject()
    content.set_data(f"BT /F1 12 Tf 40 40 Td ({text}) Tj ET".encode("latin-1"))
    page[NameObject("/Contents")] = content


def _deck_pdf(path: Path) -> Path:
    writer = PdfWriter()
    logo = _xobject(writer, _image(5), soft_mask=True)
    stamp = _xobject(writer, _image(9), soft_mask=False)
    for section, values in (("RECEPTION", range(20, 24)), ("MAIN BATHROOM", range(40, 45))):
        _page(writer, section, [])
        for value in values:
            render = _xobject(writer, _image(value), soft_mask=False)
            _page(writer, "01.", [logo, stamp, render])
    with path.open("wb") as handle:
        writer.write(handle)
    return path


def _render(value: int, page: int, section: str | None = None) -> RenderImage:
    return RenderImage(
        page_index=page,
        image=_image(value),
        digest=f"{value:064x}",
        section=section,
        section_rooms=rooms_from_label(section or ""),
    )


def _observation(page: int, *, section: str | None = None, room: str = "living", **scores):
    return RenderObservation(
        page_number=page,
        image_sha256=SHA,
        provider=SEMANTIC_PROVIDER,
        vision_room=room,
        document_section=section,
        document_rooms=list(rooms_from_label(section or "")),
        scores={**dict.fromkeys(PROBES, 0.1), **scores},
    )


class _FakeVlm(BaseHTTPRequestHandler):
    yes_for = ("marble", "window")
    room = "bathroom"

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        text = body["messages"][0]["content"][1]["text"]
        if "grammar" in body:
            choice = {"message": {"content": self.room}}
        else:
            high = any(word in text for word in self.yes_for)
            yes, no = (0.9, 0.1) if high else (0.05, 0.95)
            top = [
                {"token": " Yes", "logprob": math.log(yes)},
                {"token": " No", "logprob": math.log(no)},
            ]
            choice = {"logprobs": {"content": [{"top_logprobs": top}]}}
        payload = json.dumps({"choices": [choice]}).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, *_args) -> None:
        return


@pytest.fixture
def vlm_url():
    server = HTTPServer(("127.0.0.1", 0), _FakeVlm)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()


def test_deck_keeps_renders_and_drops_page_decoration(tmp_path: Path) -> None:
    deck = load_render_deck(_deck_pdf(tmp_path / "project.pdf"))
    assert len(deck.renders) == 9
    assert deck.overlays_skipped == 18
    assert deck.is_design_deck
    assert deck.sections == ["RECEPTION", "MAIN BATHROOM"]
    assert {render.section_rooms for render in deck.renders[:4]} == {("living",)}
    assert {render.section_rooms for render in deck.renders[4:]} == {("bathroom",)}


def test_deck_is_found_by_content_not_by_file_name(tmp_path: Path) -> None:
    deck_path = _deck_pdf(tmp_path / "plan.pdf")
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    blank = tmp_path / "3d-design.pdf"
    with blank.open("wb") as handle:
        writer.write(handle)
    found = find_design_deck([blank, deck_path])
    assert found is not None
    assert found[0] == deck_path
    assert find_design_deck([blank]) is None


def test_open_plan_divider_keeps_both_rooms() -> None:
    assert set(rooms_from_label("LIVING ROOM AND KITCHEN")) == {"living", "kitchen"}
    assert rooms_from_label("THANK YOU") == ()


def test_company_renders_cannot_leave_the_machine() -> None:
    for url in ("https://api.example.com", "http://10.0.0.5:8080", "http://127.0.0.1.evil.com"):
        with pytest.raises(RemoteVisionForbiddenError):
            LocalVlmClient(url)


def test_client_ignores_proxy_settings(vlm_url: str, monkeypatch) -> None:
    monkeypatch.setenv("http_proxy", "http://127.0.0.1:9")
    monkeypatch.delenv("no_proxy", raising=False)
    monkeypatch.delenv("NO_PROXY", raising=False)
    observation = LocalVlmClient(vlm_url).observe(_render(30, 4, "MAIN BATHROOM"))
    assert observation.page_number == 5
    assert observation.vision_room == "bathroom"
    assert observation.scores["wall_marble"] == pytest.approx(0.9)
    assert observation.scores["toilet"] == pytest.approx(0.05)
    assert observation.review is True


def test_room_outside_closed_list_is_rejected(vlm_url: str, monkeypatch) -> None:
    monkeypatch.setattr(_FakeVlm, "room", "swimming pool with ACME tiles")
    with pytest.raises(ValueError, match="closed list"):
        LocalVlmClient(vlm_url).observe(_render(30, 4))


def test_scores_are_a_closed_schema() -> None:
    good = dict.fromkeys(PROBES, 0.5)
    assert validate_scores(good) == good
    with pytest.raises(ValueError, match="closed schema"):
        validate_scores({**good, "area_m2": 0.5})
    with pytest.raises(ValueError, match="incomplete"):
        validate_scores({"door": 0.5})
    with pytest.raises(ValueError, match="out of range"):
        validate_scores({**good, "door": float("nan")})
    with pytest.raises(ValueError, match="neither"):
        yes_probability([{"token": "maybe", "logprob": -0.1}])


def test_cache_survives_restart_and_follows_the_page(vlm_url: str, tmp_path: Path) -> None:
    cache = ObservationCache(tmp_path)
    deck = RenderDeck(page_count=1, renders=[_render(30, 4, "MAIN BATHROOM")])
    first, failed = observe_deck(deck, cache=cache, client=LocalVlmClient(vlm_url))
    assert failed == 0
    moved = RenderDeck(page_count=1, renders=[_render(30, 9, "RECEPTION")])
    again, failed = observe_deck(moved, cache=ObservationCache(tmp_path), client=None)
    assert failed == 0
    assert again[0].scores == first[0].scores
    assert again[0].page_number == 10
    assert again[0].document_section == "RECEPTION"


def test_missing_inference_is_counted_not_guessed(tmp_path: Path) -> None:
    deck = RenderDeck(page_count=1, renders=[_render(31, 0)])
    found, failed = observe_deck(deck, cache=ObservationCache(tmp_path), client=None)
    assert (found, failed) == ([], 1)


def test_views_of_one_room_merge_and_one_loud_view_is_not_enough() -> None:
    evidence = summarize_semantic(
        [
            _observation(2, section="RECEPTION", floor_marble=0.9, wall_paper=0.95),
            _observation(3, section="RECEPTION", floor_marble=0.85),
            _observation(4, section="RECEPTION", floor_marble=0.7),
            _observation(6, section="MAIN BATHROOM", toilet=0.99),
        ],
        complete=True,
    )
    assert [room.pages for room in evidence.rooms] == [[2, 3, 4], [6]]
    assert evidence.rooms[0].features["floor_marble"] == "present"
    assert evidence.rooms[0].features["wall_paper"] == "uncertain"
    assert evidence.present["marble"] == [2, 3]
    assert "wallpaper" not in evidence.present
    assert "sanitary" not in evidence.present


def test_absence_needs_rendered_rooms_and_complete_inference() -> None:
    views = [
        _observation(2, section="RECEPTION"),
        _observation(3, section="MASTER BEDROOM"),
    ]
    evidence = summarize_semantic(views, complete=True)
    assert "parquet" in evidence.not_seen
    # No kitchen or bathroom was rendered, so silence says nothing about them.
    assert "kitchen" not in evidence.not_seen
    assert "sanitary" not in evidence.not_seen
    assert summarize_semantic(views, complete=False).not_seen == []
    doubtful = [*views, _observation(4, section="RECEPTION", floor_parquet=0.6)]
    assert "parquet" not in summarize_semantic(doubtful, complete=True).not_seen


def test_opencv_baseline_never_claims_absence() -> None:
    deck = RenderDeck(page_count=2, renders=[_render(1, 0), _render(2, 1)])
    evidence = summarize_opencv(deck)
    assert evidence.provider == OPENCV_PROVIDER
    assert evidence.not_seen == []


def _index(root: Path) -> None:
    directory = root / "etl" / "v2"
    directory.mkdir(parents=True)
    rows = {
        "paint|nospec|m2|d:1": ("paint", "anon-a", "anon-b"),
        "parquet|nospec|m2|d:2": ("parquet", "anon-a", "anon-b"),
        "marble|nospec|m2|d:3": ("marble", "anon-a"),
        "wallpaper|nospec|m2|d:4": ("wallpaper", "anon-b"),
    }
    pd.DataFrame(
        [
            {
                "catalog_key": key,
                "family": family,
                "spec": "",
                "description_normalized": family,
                "unit": "m2",
            }
            for key, (family, *_projects) in rows.items()
        ]
    ).to_parquet(directory / "boq_catalog.parquet", index=False)
    pd.DataFrame(
        [
            {
                "anon_id": project,
                "catalog_key": key,
                "quantity.presence": "present",
                "quantity.value": "10",
            }
            for key, (_family, *projects) in rows.items()
            for project in projects
        ]
    ).to_parquet(directory / "contracted_quantities.parquet", index=False)
    pd.DataFrame(
        [
            {
                "anon_id": "anon-a",
                "catalog_key": "paint|nospec|m2|d:1",
                "amount.presence": "present",
                "amount.value": "50",
            }
        ]
    ).to_parquet(directory / "price_history.parquet", index=False)


def _evidence(**overrides) -> VisionEvidence:
    fields = {
        "provider": SEMANTIC_PROVIDER,
        "vocabulary": ["marble", "paint", "parquet"],
        "views": 3,
        "present": {"marble": [4, 7]},
        "not_seen": ["parquet"],
    }
    return VisionEvidence(**{**fields, **overrides})


def test_vision_offers_candidates_but_never_confirms_scope(tmp_path: Path) -> None:
    _index(tmp_path)
    index = load_index(tmp_path, exclude_anon_id=None, holdout_anon_id="anon-hold")
    default = {row.item.catalog_key for row in select_items_v1(index)}
    rows = {
        row.item.catalog_key: row
        for row in select_items_visual(index, InferenceContext(), _evidence())
    }
    required = {key for key, row in rows.items() if row.inclusion == "required"}
    assert required < default
    assert rows["marble|nospec|m2|d:3"].inclusion == "optional"
    assert "render_pages=4,7" in rows["marble|nospec|m2|d:3"].reason
    assert rows["parquet|nospec|m2|d:2"].inclusion == "confirm"
    assert "wallpaper|nospec|m2|d:4" not in rows


def test_written_scope_outranks_an_unseen_finish(tmp_path: Path) -> None:
    _index(tmp_path)
    index = load_index(tmp_path, exclude_anon_id=None, holdout_anon_id="anon-hold")
    rows = select_items_visual(index, InferenceContext(scope_families=["parquet"]), _evidence())
    parquet = next(row for row in rows if row.item.family == "parquet")
    assert parquet.inclusion == "required"


def _predict(root: Path, pipeline: str, vision: VisionEvidence | None, *, excel: bool = False):
    info = root / "info.txt"
    info.write_text("apartment living\nindoor 80\n", encoding="utf-8")
    return run_predict(
        artifact_root=root,
        drawing=None,
        design=None,
        info=info,
        holdout_anon_id="anon-hold",
        pipeline=pipeline,
        run_id=f"run-{pipeline}-{'v' if vision else 'n'}",
        emit_excel=excel,
        vision=vision,
    )


def test_default_pipeline_is_untouched_by_vision(tmp_path: Path) -> None:
    _index(tmp_path)
    plain = _predict(tmp_path, "v1sel_v2qty", None)
    offered = _predict(tmp_path, "v1sel_v2qty", _evidence())
    assert plain.result.lines == offered.result.lines
    assert offered.result.visual_evidence is None


def test_semantic_pipeline_reacts_to_evidence_and_keeps_quantities(tmp_path: Path) -> None:
    _index(tmp_path)
    plain = _predict(tmp_path, "v1sel_v2qty", None)
    default = {line.item_code: line for line in plain.result.lines}
    run = _predict(tmp_path, "v1sel_v2qty_semantic", _evidence())
    swapped = _predict(
        tmp_path,
        "v1sel_v2qty_semantic",
        _evidence(present={"wallpaper": [2, 3]}, not_seen=[]),
    )
    lines = {line.item_code: line for line in run.result.lines}
    assert {key: line.inclusion for key, line in lines.items()} != {
        line.item_code: line.inclusion for line in swapped.result.lines
    }
    for key, line in default.items():
        assert lines[key].quantity == line.quantity
        assert lines[key].quantity_method == line.quantity_method


def test_semantic_pipeline_refuses_missing_or_wrong_evidence(tmp_path: Path) -> None:
    _index(tmp_path)
    with pytest.raises(ValueError, match="needs"):
        _predict(tmp_path, "v1sel_v2qty_semantic", None)
    with pytest.raises(ValueError, match="needs"):
        _predict(tmp_path, "v1sel_v2qty_semantic", _evidence(provider=OPENCV_PROVIDER))


def test_semantic_workbook_shows_evidence_pages(tmp_path: Path) -> None:
    _index(tmp_path)
    evidence = summarize_semantic(
        [_observation(page, section="RECEPTION", floor_marble=0.9) for page in (2, 3)],
        complete=True,
    )
    run = _predict(tmp_path, "v1sel_v2qty_semantic", evidence, excel=True)
    book = load_workbook(run.files["boq"])
    assert Path(run.files["boq"]).name == "DYAR_Predicted_BOQ_SEMANTIC.xlsx"
    rows = [row[:3] for row in book["أدلة بصرية"].iter_rows(values_only=True)]
    assert ("RECEPTION", "عنوان في الملف", "2, 3") in rows
    assert ("marble", None, "2, 3") in rows


def test_workbook_total_excludes_unconfirmed_candidates(tmp_path: Path) -> None:
    _index(tmp_path)
    run = _predict(tmp_path, "v1sel_v2qty_semantic", _evidence(), excel=True)
    sheet = load_workbook(run.files["certificate"]).worksheets[0]
    lines = run.result.lines
    assert {line.inclusion for line in lines} == {"required", "optional", "confirm"}
    last = 2 + len(lines)
    assert sheet.cell(last + 2, 11).value == f'=SUMIF(N3:N{last},"required",K3:K{last})'
    listed = {
        sheet.cell(row, 1).value
        for row in range(3, last + 1)
        if sheet.cell(row, 14).value == "required"
    }
    assert listed == {line.item_code for line in lines if line.inclusion == "required"}


def test_quality_scores_model_against_deck_dividers() -> None:
    quality = feature_quality(
        [
            _observation(1, section="MAIN BATHROOM", room="bathroom", toilet=0.99),
            _observation(2, section="RECEPTION", room="bathroom", toilet=0.9),
            _observation(3, section="RECEPTION", room="living"),
            _observation(4, room="kitchen"),
        ]
    )
    assert quality["labelled_views"] == 3
    assert quality["room_correct"] == 2
    assert quality["room_confusions"] == {"living -> bathroom": 1}
    toilet = quality["fixtures_vs_room_label"]["toilet"]
    assert toilet["auc"] == 1.0
    assert toilet["false_present_elsewhere"] == 1
    assert quality["finishes_verified_by_human"] is False


def test_pilot_covers_rooms_and_decks() -> None:
    sections = ("RECEPTION", "MAIN BATHROOM", "BEDROOM 1", "LIVING ROOM AND KITCHEN")
    decks = {
        "anon-a": RenderDeck(
            page_count=4, renders=[_render(i + 1, i, name) for i, name in enumerate(sections)]
        ),
        "anon-b": RenderDeck(page_count=1, renders=[_render(50, 0)]),
    }
    pilot = pick_pilot(decks)
    assert len(pilot) == 5
    assert len({render.digest for render in pilot}) == 5


def test_server_reports_missing_weights(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("DYAR_VLM_HOME", str(tmp_path))
    with pytest.raises(VisionAdapterError, match="fetch_vlm"):
        LocalVlmServer.from_env()


def test_cli_semantic_predict_needs_a_render_deck(tmp_path: Path, monkeypatch, capsys) -> None:
    _index(tmp_path)
    monkeypatch.setenv("DYAR_ARTIFACT_ROOT", str(tmp_path))
    info = tmp_path / "info.txt"
    info.write_text("apartment", encoding="utf-8")
    code = main(["predict", "--info", str(info), "--pipeline", "v1sel_v2qty_semantic"])
    assert code == 2
    assert "--design" in capsys.readouterr().err
