"""Vision pipeline errors. Remote APIs are never a fallback."""


class VisionError(RuntimeError):
    """Design-vision pipeline failure."""


class VisionAdapterError(VisionError):
    """Local adapter missing, forbidden, or misconfigured."""


class RemoteVisionForbiddenError(VisionAdapterError):
    """External vision APIs and third-party document upload are forbidden."""
