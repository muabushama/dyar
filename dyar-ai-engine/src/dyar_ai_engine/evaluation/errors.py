"""Evaluation failures. None of these may be caught and turned into a score."""

from __future__ import annotations


class ProtocolError(RuntimeError):
    """The frozen protocol was not followed."""


class LeakageError(ProtocolError):
    """A strategy could see, or tried to see, something the protocol withholds."""


class IncomparableResultsError(ProtocolError):
    """Two results were scored on different targets, identities, projects or definitions."""


class StrategyFailedError(ProtocolError):
    """The strategy raised inside its isolated process."""
