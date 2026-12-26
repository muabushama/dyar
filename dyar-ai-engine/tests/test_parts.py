from dyar_ai_engine.parts import ENGINE_PARTS, require_known_part


def test_twelve_hybrid_parts() -> None:
    assert len(ENGINE_PARTS) == 12
    assert len(set(ENGINE_PARTS)) == 12
    assert "three_d_engine_hooks" in ENGINE_PARTS
    assert "quantity_takeoff" in ENGINE_PARTS


def test_unknown_part_rejected() -> None:
    try:
        require_known_part("invented_part")
    except ValueError as exc:
        assert "Unknown engine part" in str(exc)
    else:
        raise AssertionError("expected ValueError")
