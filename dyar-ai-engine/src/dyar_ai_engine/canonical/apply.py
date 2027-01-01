"""Rewrite ETL frames from old to canonical identities. Missing stays missing."""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pandas as pd

from dyar_ai_engine.canonical.mapping import IdentityMap, SourceItem
from dyar_ai_engine.schema.values import Presence

COST_SUFFIXES = ("|material", "|labor")
MAP_FILE = Path("canonical") / "identity-map.json"


def map_path(artifact_root: Path) -> Path:
    return Path(artifact_root) / MAP_FILE


def load_saved_map(artifact_root: Path) -> IdentityMap:
    path = map_path(artifact_root)
    if not path.is_file():
        raise FileNotFoundError("canonical identity map missing; run canonical build first")
    return IdentityMap.load(path)


def source_items(contracted: pd.DataFrame, catalog: pd.DataFrame) -> list[SourceItem]:
    """Old identities that occur in `contracted`. Callers filter projects first."""
    projects = contracted.groupby("catalog_key")["anon_id"].agg(frozenset)
    return [
        SourceItem(
            catalog_key=str(row["catalog_key"]),
            description=str(row["description_normalized"] or ""),
            unit=str(row["unit"] or ""),
            projects=projects[row["catalog_key"]],
        )
        for row in catalog.to_dict("records")
        if row["catalog_key"] in projects.index
    ]


def _split(key: str) -> tuple[str, str]:
    for suffix in COST_SUFFIXES:
        if key.endswith(suffix):
            return key[: -len(suffix)], suffix
    return key, ""


def _last_present(rows: pd.DataFrame, column: str) -> Decimal | None:
    found = rows[rows[f"{column}.presence"].astype(str) == str(Presence.PRESENT)]
    return Decimal(str(found[f"{column}.value"].iloc[-1])) if len(found) else None


def canonicalize_contracted(frame: pd.DataFrame, identity: IdentityMap) -> pd.DataFrame:
    """Lines that merge inside one project are added; if any is unknown the sum is unknown."""
    out = frame.copy()
    old = out["catalog_key"].astype(str)
    out["catalog_key"] = old.map(identity.resolve)
    replaced = []
    drop: list[object] = []
    for _, rows in out.groupby(["anon_id", "catalog_key"], sort=False):
        parts = old.loc[rows.index]
        if parts.nunique() < 2:
            continue
        values = [_last_present(rows[parts == key], "quantity") for key in parts.unique()]
        known = all(value is not None for value in values)
        line = rows.iloc[-1].copy()
        line["quantity.presence"] = str(Presence.PRESENT if known else Presence.MISSING)
        line["quantity.value"] = str(sum(values, Decimal("0"))) if known else None
        line["quantity.original"] = None
        drop.extend(rows.index)
        replaced.append(line)
    if replaced:
        out = pd.concat([out.drop(index=drop), pd.DataFrame(replaced)]).sort_index()
    return out


def canonicalize_prices(
    frame: pd.DataFrame, identity: IdentityMap, contracted: pd.DataFrame
) -> pd.DataFrame:
    """Rates that merge inside one project are weighted by quantity when every part is known."""
    out = frame.copy()
    if not len(out):
        return out
    old = out["catalog_key"].astype(str)
    out["catalog_key"] = old.map(
        lambda key: identity.resolve(_split(key)[0]) + _split(key)[1]
    )
    replaced = []
    drop: list[object] = []
    for (anon, _), rows in out.groupby(["anon_id", "catalog_key"], sort=False):
        parts = old.loc[rows.index]
        if parts.nunique() < 2:
            continue
        rates = {key: _last_present(rows[parts == key], "amount") for key in parts.unique()}
        known = {key: rate for key, rate in rates.items() if rate is not None}
        if not known:
            continue
        if len(set(known.values())) == 1:
            rate = next(iter(known.values()))
        else:
            mine = contracted[contracted["anon_id"] == anon]
            weights = {
                key: _last_present(mine[mine["catalog_key"] == _split(key)[0]], "quantity")
                for key in known
            }
            total = sum((value or Decimal("0") for value in weights.values()), Decimal("0"))
            if len(known) < len(rates) or None in weights.values() or total <= 0:
                continue
            rate = sum((known[key] * weights[key] for key in known), Decimal("0")) / total
        line = rows.iloc[-1].copy()
        line["amount.presence"] = str(Presence.PRESENT)
        line["amount.value"] = str(rate)
        line["amount.original"] = None
        drop.extend(rows.index)
        replaced.append(line)
    if replaced:
        out = pd.concat([out.drop(index=drop), pd.DataFrame(replaced)]).sort_index()
    return out


def representatives(contracted: pd.DataFrame, identity: IdentityMap) -> dict[str, str]:
    """Old identity that stands for each canonical one: most projects, then smallest key."""
    spread = contracted.groupby("catalog_key")["anon_id"].nunique()
    best: dict[str, tuple[int, str]] = {}
    for old, count in spread.items():
        new = identity.resolve(str(old))
        rank = (-int(count), str(old))
        if new not in best or rank < best[new]:
            best[new] = rank
    return {new: rank[1] for new, rank in best.items()}


def canonicalize_tables(
    contracted: pd.DataFrame,
    prices: pd.DataFrame,
    catalog: pd.DataFrame,
    identity: IdentityMap,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """`contracted` must already exclude the target project, so its wording cannot leak in."""
    chosen = {old: new for new, old in representatives(contracted, identity).items()}
    kept = catalog[catalog["catalog_key"].isin(chosen)].copy()
    kept["catalog_key"] = kept["catalog_key"].map(chosen)
    return (
        canonicalize_contracted(contracted, identity),
        canonicalize_prices(prices, identity, contracted),
        kept,
    )
