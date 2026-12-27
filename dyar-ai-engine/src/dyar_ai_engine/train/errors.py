"""Training errors. Holdout stays locked. Leakage is a hard failure."""


class TrainingError(RuntimeError):
    """Training pipeline failure."""


class HoldoutTrainingError(TrainingError):
    """Holdout project rows cannot enter fit, transforms, or nested CV."""


class LeakageError(TrainingError):
    """Forbidden inference-time leakage (executed qty, payments, final cost, future prices)."""


class CoverageError(TrainingError):
    """Item-specific or CatBoost training refused for insufficient project coverage."""
