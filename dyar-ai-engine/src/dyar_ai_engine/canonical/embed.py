"""Optional local sentence embeddings. They rank review candidates and never confirm a match."""

from __future__ import annotations

import hashlib
import os
from collections.abc import Sequence
from pathlib import Path

import numpy as np

MODEL_ID = "ibm-granite/granite-embedding-107m-multilingual"
MODEL_REVISION = "d6cffd338414d6a1c1f5decfad5fec62eebc90d5"
MODEL_LICENSE = "Apache-2.0"
FILES = {
    "model.onnx": "387e6f91dce3c651cb3dc06661d74fb1d3947f20ed9c3ecf49d2b3b77086b954",
    "tokenizer.json": "7fc9e475f2ac473f070052d92b0c46ec2b91d9cd672935feb6fd837a65d33f78",
}


def model_home() -> Path:
    return Path(os.environ.get("DYAR_EMBEDDER_HOME") or Path.home() / "dyar-models" / "embedder")


def verify(home: Path) -> None:
    for name, expected in FILES.items():
        digest = hashlib.sha256()
        with (home / name).open("rb") as handle:
            for block in iter(lambda: handle.read(1 << 20), b""):
                digest.update(block)
        if digest.hexdigest() != expected:
            raise ValueError(f"{name} does not match the pinned checksum")


def embed(texts: Sequence[str], *, home: Path | None = None, threads: int = 2) -> np.ndarray:
    """Unit-length CLS vectors. Reads local files only; there is no network path here."""
    import onnxruntime as ort
    from tokenizers import Tokenizer

    home = home or model_home()
    verify(home)
    tokenizer = Tokenizer.from_file(str(home / "tokenizer.json"))
    tokenizer.enable_truncation(256)
    tokenizer.enable_padding()
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(
        str(home / "model.onnx"), options, providers=["CPUExecutionProvider"]
    )
    parts = []
    for start in range(0, len(texts), 16):
        batch = tokenizer.encode_batch(list(texts[start : start + 16]))
        hidden = session.run(
            None,
            {
                "input_ids": np.array([row.ids for row in batch]),
                "attention_mask": np.array([row.attention_mask for row in batch]),
            },
        )[0][:, 0]
        parts.append(hidden / np.linalg.norm(hidden, axis=1, keepdims=True))
    return np.concatenate(parts) if parts else np.zeros((0, 384))


def cosine_pairs(
    keys: Sequence[str], vectors: np.ndarray, *, minimum: float
) -> dict[tuple[str, str], float]:
    """Cosine of each sorted key pair at or above `minimum`."""
    order = sorted(range(len(keys)), key=lambda index: keys[index])
    similarity = vectors[order] @ vectors[order].T
    found = {}
    for left, right in zip(*np.nonzero(np.triu(similarity >= minimum, 1)), strict=True):
        found[(keys[order[left]], keys[order[right]])] = round(float(similarity[left, right]), 4)
    return found
