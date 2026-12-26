"""Source coordinates preserved on every extracted row."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class SourceRef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    document_id: str
    original_name: str
    source_uri: str = Field(min_length=1)
    page: int | None = None
    worksheet: str | None = None
    cell: str | None = None
    sha256: str | None = None
