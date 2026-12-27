"""Drawing extraction errors. Missing scale never becomes an invented size."""


class DrawingError(ValueError):
    """Base drawing-extraction error."""


class MissingScaleError(DrawingError):
    """Geometry exists but world units cannot be measured."""


class DrawingAdapterError(DrawingError):
    """Future DXF/IFC adapter called; interface only."""
