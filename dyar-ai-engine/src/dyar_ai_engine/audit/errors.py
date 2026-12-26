"""Audit errors. Do not include confidential cell values in messages."""


class AuditError(RuntimeError):
    """Base audit failure."""


class HoldoutIsolationError(AuditError):
    """Development tools tried to read holdout target contents."""


class AuditBlockedError(AuditError):
    """Cannot audit real data (missing tree, credentials, or eligible holdout)."""
