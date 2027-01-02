"""python -m dyar_ai_engine.evaluation"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

from dyar_ai_engine.evaluation.errors import ProtocolError
from dyar_ai_engine.evaluation.harness import load_plugin, run_experiment
from dyar_ai_engine.evaluation.identity import load_identity_map
from dyar_ai_engine.evaluation.protocol import PROTOCOL_VERSION, assert_frozen
from dyar_ai_engine.evaluation.stats import paired_differences, require_comparable, summarize_paired
from dyar_ai_engine.evaluation.strategies import builtin_experiments


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="dyar-ai-engine.evaluation")
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser("run", help="Score one experiment under the frozen protocol")
    run.add_argument("--experiment", required=True)
    run.add_argument("--train-version", default="v3")
    run.add_argument("--target-version", default="v3")
    run.add_argument("--identity-map", type=Path, default=None)
    run.add_argument("--out", type=Path, default=None)
    run.add_argument("--plugin", default="")
    run.add_argument("--target-rule", default="contracted")
    compare = sub.add_parser("compare", help="Paired comparison of two result files")
    compare.add_argument("left", type=Path)
    compare.add_argument("right", type=Path)
    compare.add_argument("--metric", default="required.macro.f1")
    sub.add_parser("status", help="Print the frozen protocol hash")
    verify = sub.add_parser("blind-verify", help="Check the freeze manifest")
    verify.add_argument("--manifest", type=Path, required=True)
    verify.add_argument("--rehearsal", action="store_true")
    inputs = sub.add_parser("blind-inputs", help="Admit pre-construction inputs")
    inputs.add_argument("--project-dir", type=Path, required=True)
    inputs.add_argument("--project-id", required=True)
    sub.add_parser("blind-predict", help="Predict without reading targets")
    sub.add_parser("blind-seal", help="Seal the prediction")
    compare_once = sub.add_parser("blind-compare", help="Compare a sealed prediction once")
    compare_once.add_argument("--i-confirm-one-comparison", action="store_true")
    sub.add_parser("blind-report", help="Write the blind report")
    fetch = sub.add_parser("blind-fetch", help="Copy files for a blind run")
    fetch.add_argument("--source", type=Path, required=True)
    fetch.add_argument("--certificate", action="store_true")
    args = parser.parse_args(argv)
    if args.command == "status":
        print(json.dumps({"protocol_version": PROTOCOL_VERSION, "protocol_hash": assert_frozen()}))
        return 0
    if args.command == "compare":
        left = json.loads(args.left.read_text(encoding="utf-8"))
        right = json.loads(args.right.read_text(encoding="utf-8"))
        require_comparable(left, right)
        metric = args.metric
        print(json.dumps(_compare(left, right, metric), indent=2))
        return 0
    if args.command.startswith("blind-"):
        return _blind(args)
    settings = _roots()
    plugin = load_plugin(args.plugin) if args.plugin else None
    identity = load_identity_map(args.identity_map) if args.identity_map else None
    if args.experiment not in builtin_experiments() and plugin is None:
        raise ProtocolError(f"unknown experiment {args.experiment}")
    payload = run_experiment(
        args.experiment,
        data_root=settings[0],
        artifact_root=settings[1],
        drive_folder_id=settings[2],
        train_version=args.train_version,
        target_version=args.target_version,
        identity=identity,
        out_dir=args.out,
        plugin=plugin,
        target_rule=args.target_rule,
    )
    summary = {
        "experiment": payload.get("experiment"),
        "available": payload.get("available", True),
        "reason": payload.get("reason"),
        "legacy": payload.get("legacy"),
        "mapped_required_f1": _dig(payload, "mapped", "required", "macro", "f1"),
        "target_fingerprint": (payload.get("target_fingerprint") or {}).get("all"),
    }
    print(json.dumps(summary, indent=2, default=str))
    return 0


def _blind(args: argparse.Namespace) -> int:
    from dyar_ai_engine.evaluation import blind
    from dyar_ai_engine.mvp.development import require_holdout_id

    root = Path(os.environ["DYAR_ARTIFACT_ROOT"]) / "evaluation"
    artifacts = Path(os.environ["DYAR_ARTIFACT_ROOT"])
    if args.command == "blind-verify":
        print(
            json.dumps(
                blind.verify(
                    root, args.manifest, rehearsal=args.rehearsal, artifact_root=artifacts
                ),
                indent=2,
            )
        )
    elif args.command == "blind-inputs":
        locked = require_holdout_id(artifacts)
        if args.project_id == locked:
            raise ProtocolError("the locked project is not rehearsed by this command")
        print(json.dumps(blind.admit_inputs(root, args.project_dir, project_id=args.project_id)))
    elif args.command == "blind-predict":
        state = json.loads((blind.run_dir(root) / "state.json").read_text(encoding="utf-8"))
        lock = json.loads((artifacts / "audit" / "holdout-lock.json").read_text(encoding="utf-8"))
        train = tuple(
            item for item in lock["development_anon_ids"] if item != state["project_id"]
        )
        print(json.dumps(blind.predict(root, artifact_root=artifacts, train_ids=train)))
    elif args.command == "blind-seal":
        print(json.dumps(blind.seal(root), indent=2))
    elif args.command == "blind-compare":
        scored = blind.unseal_and_compare(
            root, artifact_root=artifacts, confirm=args.i_confirm_one_comparison
        )
        print(json.dumps({"required_f1": scored["required"]["f1"]}, indent=2))
    elif args.command == "blind-report":
        print(json.dumps(blind.report(root), indent=2, default=str))
    elif args.command == "blind-fetch":
        blind.fetch_inputs(root, args.source, certificate=args.certificate)
        print(json.dumps({"fetched": True, "certificate": args.certificate}))
    return 0


def _compare(left: dict, right: dict, metric: str) -> dict[str, object]:
    def _fold_values(payload: dict) -> dict[str, float]:
        out = {}
        for project, row in payload["folds"].items():
            value = row
            for part in metric.split("."):
                value = value[part]
            out[project] = float(value)
        return out

    higher = not metric.endswith("error") and "wape" not in metric
    diffs = paired_differences(_fold_values(left), _fold_values(right))
    return {"metric": metric, **summarize_paired(diffs, higher_is_better=higher)}


def _roots() -> tuple[Path, Path, str]:
    data = os.environ.get("DYAR_DATA_ROOT")
    artifacts = os.environ.get("DYAR_ARTIFACT_ROOT")
    folder = os.environ.get("DYAR_DRIVE_FOLDER_ID")
    if not data or not artifacts or not folder:
        raise ProtocolError(
            "DYAR_DATA_ROOT, DYAR_ARTIFACT_ROOT and DYAR_DRIVE_FOLDER_ID are required"
        )
    return Path(data), Path(artifacts), folder


def _dig(payload: dict, *keys: str):
    value = payload
    for key in keys:
        if not isinstance(value, dict) or key not in value:
            return None
        value = value[key]
    return value


if __name__ == "__main__":
    raise SystemExit(main())
