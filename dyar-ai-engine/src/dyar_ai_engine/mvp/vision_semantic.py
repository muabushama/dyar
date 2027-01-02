"""Semantic vision with a local open-weight model. Images never leave this machine.

The model only answers closed questions (room choice, yes/no). It has no free-text channel
into the estimate, so it cannot introduce brands, measurements, quantities or hidden services.
"""

from __future__ import annotations

import base64
import hashlib
import json
import math
import os
import socket
import subprocess
import time
import urllib.request
from collections.abc import Callable
from pathlib import Path
from statistics import median
from typing import Literal
from urllib.parse import urlparse

import cv2
import numpy as np
from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.mvp.render_pages import RenderDeck, RenderImage
from dyar_ai_engine.vision.errors import RemoteVisionForbiddenError, VisionAdapterError

MODEL_ID = "SmolVLM2-2.2B-Instruct"
MODEL_LICENSE = "Apache-2.0"
QUANTIZATION = "GGUF Q8_0 (text and vision projector)"
MODEL_SHA256 = "c850ffa51b0708be8911766e1d35e8e71365e987c8efb2513a7f237baade074f"
MMPROJ_SHA256 = "ae07ea1facd07dd3230c4483b63e8cda96c6944ad2481f33d531f79e892dd024"
PROMPT_VERSION = "probe-v1"
SEMANTIC_PROVIDER = "smolvlm2-local"
OPENCV_PROVIDER = "opencv-mean-bgr-v1"

# Fixed before any strategy was scored. Not tuned on certificate labels.
PRESENT = 0.80
LIKELY = 0.50
MIN_PRESENT_VIEWS = 2
MAX_SIDE = 768

ROOM_CHOICES = (
    "living room",
    "reception",
    "dining room",
    "bedroom",
    "bathroom",
    "kitchen",
    "corridor",
    "terrace",
    "other",
)
_ROOM_COARSE = {
    "living room": "living",
    "reception": "living",
    "dining room": "living",
}

PROBES: dict[str, str] = {
    "floor_marble": "Is the floor made of marble?",
    "floor_tile": "Is the floor covered with tiles?",
    "floor_parquet": "Is the floor made of wood or parquet?",
    "wall_paint": "Are the walls painted?",
    "wall_paper": "Is there wallpaper on a wall?",
    "wall_tile": "Are the walls covered with tiles?",
    "wall_marble": "Is there marble on a wall?",
    "wall_panels": "Is there wood panelling or decorative wall panelling?",
    "moldings": "Are there decorative moldings on the walls?",
    "gypsum_ceiling": "Is there a false ceiling with recessed edges or hidden light strips?",
    "spotlights": "Are there recessed spotlights in the ceiling?",
    "chandelier": "Is there a chandelier or pendant lamp?",
    "door": "Is a door visible?",
    "window": "Is a window visible?",
    "toilet": "Is a toilet visible?",
    "washbasin": "Is a washbasin visible?",
    "shower": "Is a shower visible?",
    "bathtub": "Is a bathtub visible?",
    "kitchen_cabinets": "Are kitchen cabinets visible?",
    "wardrobe": "Is a built-in wardrobe visible?",
    "tv_unit": "Is a built-in TV wall unit visible?",
}

# A render cannot tell ceramic from porcelain, so a tile answer supports both as candidates.
PROBE_FAMILIES: dict[str, tuple[str, ...]] = {
    "floor_marble": ("marble",),
    "wall_marble": ("marble",),
    "floor_tile": ("ceramic_tile", "porcelain_tile"),
    "wall_tile": ("ceramic_tile", "porcelain_tile"),
    "floor_parquet": ("parquet",),
    "wall_paint": ("paint",),
    "wall_paper": ("wallpaper",),
    "wall_panels": ("cladding",),
    "gypsum_ceiling": ("gypsum_ceiling",),
    "spotlights": ("lighting",),
    "chandelier": ("lighting",),
    "door": ("door",),
    "window": ("window",),
    "toilet": ("sanitary",),
    "washbasin": ("sanitary",),
    "shower": ("sanitary",),
    "bathtub": ("sanitary",),
    "kitchen_cabinets": ("kitchen",),
}

# Decks omit rooms. A finish may only be called absent when the rooms that would show it
# were actually rendered.
ABSENCE_NEEDS_ROOMS: dict[str, tuple[str, ...]] = {
    "parquet": ("bedroom", "living"),
    "wallpaper": ("bedroom", "living"),
    "marble": ("living", "bathroom"),
    "ceramic_tile": ("bathroom", "living"),
    "porcelain_tile": ("bathroom", "living"),
    "cladding": ("bedroom", "living"),
    "gypsum_ceiling": ("bedroom", "living"),
    "sanitary": ("bathroom",),
    "kitchen": ("kitchen",),
}

Level = Literal["present", "uncertain", "not_seen"]


class RenderObservation(BaseModel):
    """One render. Scores are model confidences, not measurements."""

    model_config = ConfigDict(extra="forbid")

    page_number: int = Field(ge=1)
    image_sha256: str = Field(min_length=64, max_length=64)
    provider: str
    prompt_version: str = PROMPT_VERSION
    vision_room: str | None = None
    document_section: str | None = None
    document_rooms: list[str] = Field(default_factory=list)
    scores: dict[str, float] = Field(default_factory=dict)
    seconds: float = 0.0
    review: bool = True

    @property
    def rooms(self) -> list[str]:
        """The deck's own divider outranks the model's guess."""
        if self.document_rooms:
            return self.document_rooms
        return [self.vision_room] if self.vision_room else []


class RoomSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str
    room_types: list[str]
    label_source: Literal["document_divider", "vision"]
    pages: list[int]
    features: dict[str, Level]


class VisionEvidence(BaseModel):
    """Project-level visual evidence. Candidates only, never confirmed scope."""

    model_config = ConfigDict(extra="forbid")

    provider: str
    vocabulary: list[str]
    views: int
    rooms: list[RoomSummary] = Field(default_factory=list)
    present: dict[str, list[int]] = Field(default_factory=dict)
    not_seen: list[str] = Field(default_factory=list)
    review: bool = True

    def families(self) -> set[str]:
        return set(self.present)


def validate_scores(scores: dict[str, float]) -> dict[str, float]:
    unknown = set(scores) - set(PROBES)
    if unknown:
        raise ValueError(f"vision returned fields outside the closed schema: {sorted(unknown)}")
    missing = set(PROBES) - set(scores)
    if missing:
        raise ValueError(f"vision response incomplete: {sorted(missing)}")
    for name, value in scores.items():
        if not (math.isfinite(value) and 0.0 <= value <= 1.0):
            raise ValueError(f"vision score out of range for {name}")
    return scores


def assert_loopback(url: str) -> str:
    host = urlparse(url).hostname
    if host not in {"127.0.0.1", "localhost", "::1"}:
        raise RemoteVisionForbiddenError("semantic vision only talks to a loopback server")
    return url


class LocalVlmClient:
    def __init__(self, base_url: str, *, timeout: float = 600) -> None:
        self.base_url = assert_loopback(base_url).rstrip("/")
        self.timeout = timeout
        # An inherited HTTP proxy would forward company renders off this machine.
        self._opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def observe(self, render: RenderImage) -> RenderObservation:
        started = time.perf_counter()
        url = _data_url(render.image)
        room = self._room(url)
        scores = {name: self._yes(url, question) for name, question in PROBES.items()}
        return RenderObservation(
            page_number=render.page_index + 1,
            image_sha256=render.digest,
            provider=SEMANTIC_PROVIDER,
            vision_room=room,
            document_section=render.section,
            document_rooms=list(render.section_rooms),
            scores=validate_scores(scores),
            seconds=round(time.perf_counter() - started, 2),
        )

    def _room(self, url: str) -> str:
        grammar = "root ::= " + " | ".join(f'"{name}"' for name in ROOM_CHOICES)
        body = self._chat(
            url,
            f"What type of room is this? Answer with one of: {', '.join(ROOM_CHOICES)}.",
            max_tokens=8,
            grammar=grammar,
        )
        answer = str(body["choices"][0]["message"]["content"]).strip().casefold()
        if answer not in ROOM_CHOICES:
            raise ValueError("vision returned a room outside the closed list")
        return _ROOM_COARSE.get(answer, answer)

    def _yes(self, url: str, question: str) -> float:
        body = self._chat(
            url, f"{question} Answer yes or no.", max_tokens=1, logprobs=True, top_logprobs=20
        )
        options = body["choices"][0]["logprobs"]["content"][0]["top_logprobs"]
        return yes_probability(options)

    def _chat(self, url: str, text: str, **extra) -> dict:
        payload = {
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "image_url", "image_url": {"url": url}},
                        {"type": "text", "text": text},
                    ],
                }
            ],
            "temperature": 0,
            "cache_prompt": True,
            **extra,
        }
        request = urllib.request.Request(
            f"{self.base_url}/v1/chat/completions",
            json.dumps(payload).encode("utf-8"),
            {"Content-Type": "application/json"},
        )
        with self._opener.open(request, timeout=self.timeout) as response:
            return json.load(response)


def yes_probability(options: list[dict]) -> float:
    yes = no = 0.0
    for option in options:
        token = str(option["token"]).strip().casefold()
        if token == "yes":
            yes += math.exp(float(option["logprob"]))
        elif token == "no":
            no += math.exp(float(option["logprob"]))
    if yes + no == 0:
        raise ValueError("vision gave neither yes nor no")
    return round(yes / (yes + no), 4)


class LocalVlmServer:
    """llama.cpp server bound to loopback. Records load time and peak memory."""

    def __init__(self, *, binary: Path, model: Path, mmproj: Path, threads: int | None = None):
        for path in (binary, model, mmproj):
            if not path.is_file():
                raise VisionAdapterError(
                    f"local vision file missing: {path.name}. Run scripts/fetch_vlm.sh"
                )
        self.binary, self.model, self.mmproj = binary, model, mmproj
        self.threads = threads or os.cpu_count() or 1
        self.load_seconds: float | None = None
        self._process: subprocess.Popen | None = None
        self.port = 0

    @classmethod
    def from_env(cls) -> LocalVlmServer:
        home = Path(os.environ.get("DYAR_VLM_HOME") or Path.home() / "dyar-models")
        binary = next(iter(sorted(home.glob("llama-*/llama-server"))), home / "llama-server")
        return cls(
            binary=binary,
            model=home / "SmolVLM2-2.2B-Instruct-Q8_0.gguf",
            mmproj=home / "mmproj-SmolVLM2-2.2B-Instruct-Q8_0.gguf",
        )

    def verify_weights(self) -> None:
        for path, expected in ((self.model, MODEL_SHA256), (self.mmproj, MMPROJ_SHA256)):
            with path.open("rb") as handle:
                actual = hashlib.file_digest(handle, "sha256").hexdigest()
            if actual != expected:
                raise VisionAdapterError(f"checksum mismatch for {path.name}")

    def __enter__(self) -> LocalVlmServer:
        self.verify_weights()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        started = time.perf_counter()
        self._process = subprocess.Popen(
            [
                str(self.binary),
                "-m", str(self.model),
                "--mmproj", str(self.mmproj),
                "--host", "127.0.0.1",
                "--port", str(self.port),
                "-c", "4096",
                "-np", "1",
                "-t", str(self.threads),
                "--cache-ram", "0",
                "--offline",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        while time.perf_counter() - started < 300:
            if self._process.poll() is not None:
                raise VisionAdapterError("local vision server exited during load")
            try:
                with opener.open(f"{self.url}/health", timeout=2) as response:
                    if response.status == 200:
                        self.load_seconds = round(time.perf_counter() - started, 2)
                        return self
            except OSError:
                time.sleep(0.1)
        self.__exit__(None, None, None)
        raise VisionAdapterError("local vision server did not become ready")

    def __exit__(self, *_exc) -> None:
        if self._process is not None and self._process.poll() is None:
            self._process.terminate()
            try:
                self._process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                self._process.kill()
                self._process.wait()

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def peak_memory_mb(self) -> int | None:
        if self._process is None:
            return None
        try:
            status = Path(f"/proc/{self._process.pid}/status").read_text(encoding="utf-8")
        except OSError:
            return None
        for line in status.splitlines():
            if line.startswith("VmHWM:"):
                return int(line.split()[1]) // 1024
        return None


class ObservationCache:
    """Private cache. The key covers pixels, weights and questions."""

    def __init__(self, artifact_root: Path) -> None:
        self.directory = artifact_root / "mvp" / "vision-semantic-cache"

    def _path(self, digest: str) -> Path:
        material = json.dumps(
            [digest, MODEL_SHA256, MMPROJ_SHA256, PROMPT_VERSION, MAX_SIDE, PROBES, ROOM_CHOICES]
        )
        return self.directory / f"{hashlib.sha256(material.encode()).hexdigest()}.json"

    def get(self, render: RenderImage) -> RenderObservation | None:
        path = self._path(render.digest)
        if not path.is_file():
            return None
        cached = RenderObservation.model_validate_json(path.read_text(encoding="utf-8"))
        validate_scores(cached.scores)
        # The same picture can sit on another page or under another divider.
        return cached.model_copy(
            update={
                "page_number": render.page_index + 1,
                "document_section": render.section,
                "document_rooms": list(render.section_rooms),
            }
        )

    def put(self, render: RenderImage, observation: RenderObservation) -> None:
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        path = self._path(render.digest)
        partial = path.with_suffix(".partial")
        partial.write_text(observation.model_dump_json(indent=2) + "\n", encoding="utf-8")
        partial.chmod(0o600)
        partial.replace(path)


class VisionCancelled(Exception):
    """The caller asked to stop before every render was observed."""


def observe_deck(
    deck: RenderDeck,
    *,
    cache: ObservationCache,
    client: LocalVlmClient | None,
    on_result: Callable[[RenderObservation | None, bool], None] | None = None,
    should_cancel: Callable[[], bool] | None = None,
) -> tuple[list[RenderObservation], int]:
    """Returns observations and the number of renders that could not be observed.

    Cached renders are never sent to the model again. Missing renders stay missing
    unless a local client is provided. Cancellation is checked before each render.
    """
    found: list[RenderObservation] = []
    failures = 0
    for render in deck.renders:
        if should_cancel is not None and should_cancel():
            raise VisionCancelled
        observation = cache.get(render)
        cached = observation is not None
        if observation is None and client is not None:
            try:
                observation = client.observe(render)
                cache.put(render, observation)
            except (OSError, ValueError, KeyError, IndexError):
                observation = None
        if observation is None:
            failures += 1
        else:
            found.append(observation)
        if on_result is not None:
            on_result(observation, cached)
    return found, failures


def summarize_semantic(
    observations: list[RenderObservation], *, complete: bool
) -> VisionEvidence:
    """Merge repeated views of a room, then derive project-level candidate families."""
    groups: dict[tuple[str, str], list[RenderObservation]] = {}
    for item in observations:
        if item.document_section:
            key = ("document_divider", item.document_section)
        else:
            key = ("vision", item.vision_room or "unknown")
        groups.setdefault(key, []).append(item)
    rooms = [
        RoomSummary(
            label=label,
            room_types=members[0].rooms,
            label_source=source,  # type: ignore[arg-type]
            pages=sorted({item.page_number for item in members}),
            features={
                name: _level([item.scores[name] for item in members]) for name in PROBES
            },
        )
        for (source, label), members in groups.items()
    ]
    present: dict[str, set[int]] = {}
    likely: set[str] = set()
    for name, families in PROBE_FAMILIES.items():
        pages = {item.page_number for item in observations if item.scores[name] >= PRESENT}
        if any(item.scores[name] >= LIKELY for item in observations):
            likely.update(families)
        if len(pages) >= MIN_PRESENT_VIEWS:
            for family in families:
                present.setdefault(family, set()).update(pages)
    rendered = {room for item in observations for room in item.rooms}
    not_seen = [
        family
        for family, needed in sorted(ABSENCE_NEEDS_ROOMS.items())
        if complete and family not in likely and set(needed) <= rendered
    ]
    return VisionEvidence(
        provider=SEMANTIC_PROVIDER,
        vocabulary=sorted({family for group in PROBE_FAMILIES.values() for family in group}),
        views=len(observations),
        rooms=rooms,
        present={family: sorted(pages) for family, pages in sorted(present.items())},
        not_seen=not_seen,
    )


def summarize_opencv(deck: RenderDeck) -> VisionEvidence:
    """Colour-only baseline on the same renders. Positive evidence only."""
    from dyar_ai_engine.mvp.vision_local import _families

    present: dict[str, set[int]] = {}
    for render in deck.renders:
        for family in _families(render.image):
            present.setdefault(family, set()).add(render.page_index + 1)
    return VisionEvidence(
        provider=OPENCV_PROVIDER,
        vocabulary=["ceramic_tile", "cladding", "paint"],
        views=len(deck.renders),
        present={
            family: sorted(pages)
            for family, pages in sorted(present.items())
            if len(pages) >= MIN_PRESENT_VIEWS
        },
    )


def _level(values: list[float]) -> Level:
    if max(values) >= PRESENT and median(values) >= LIKELY:
        return "present"
    if max(values) < LIKELY:
        return "not_seen"
    return "uncertain"


def _data_url(image: np.ndarray) -> str:
    height, width = image.shape[:2]
    scale = MAX_SIDE / max(height, width)
    resized = cv2.resize(
        image,
        (max(1, round(width * scale)), max(1, round(height * scale))),
        interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC,
    )
    ok, encoded = cv2.imencode(".jpg", resized, [cv2.IMWRITE_JPEG_QUALITY, 95])
    if not ok:
        raise ValueError("render could not be encoded")
    return "data:image/jpeg;base64," + base64.b64encode(encoded.tobytes()).decode("ascii")
