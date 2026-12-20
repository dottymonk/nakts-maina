from typing import Any, Literal, Optional
from pydantic import BaseModel, Field, field_validator
from pydantic_core import PydanticCustomError

AllowedCategory = Literal[
    "Ģeogrāfija",
    "Skaitļi un metodika",
    "Noziedzīgu nodarījumu smagums",
    "Likums",
    "Viktorīna",
    "Panākumi un progress",
    "Kļūdas un padomi",
    "Vēsture",
    "Cietušie",
    "Nakts maiņa",
]


def _strip_text(value: Any) -> Any:
    """Trim surrounding whitespace before the length checks run, so a title
    of only spaces fails min_length instead of being stored blank."""
    return value.strip() if isinstance(value, str) else value


def _reject_null(value: Any) -> Any:
    """Field validators only run for keys present in the request body, so this
    rejects an explicit `null` while an omitted field stays untouched."""
    if value is None:
        raise PydanticCustomError("null_not_allowed", "Lauks nedrīkst būt null — izlaid to, ja nav jāmaina.")
    return value


class InspectorNoteCreate(BaseModel):
    title: str = Field(
        ..., min_length=3, max_length=120, description="Virsraksts (min. 3 simboli)"
    )
    comment_text: str = Field(
        ..., min_length=10, max_length=1000, description="Komentāra teksts (min. 10 simboli)"
    )
    category: AllowedCategory = Field(
        default="Nakts maiņa", description="Komentāra kategorija"
    )
    territory_id: Optional[int] = Field(default=None, ge=1)
    article_id: Optional[int] = Field(default=None, ge=1)

    @field_validator("title", "comment_text", mode="before")
    @classmethod
    def _trimmed(cls, value: Any) -> Any:
        return _strip_text(value)


class InspectorNoteUpdate(BaseModel):
    """Partial update: omitted fields are left as they are.
    `title`, `comment_text` and `category` may not be set to null;
    `territory_id` / `article_id` may be null to unlink the note."""

    title: Optional[str] = Field(
        default=None, min_length=3, max_length=120, description="Virsraksts (min. 3 simboli)"
    )
    comment_text: Optional[str] = Field(
        default=None, min_length=10, max_length=1000, description="Komentāra teksts (min. 10 simboli)"
    )
    category: Optional[AllowedCategory] = Field(default=None, description="Komentāra kategorija")
    territory_id: Optional[int] = Field(default=None, ge=1)
    article_id: Optional[int] = Field(default=None, ge=1)

    @field_validator("title", "comment_text", "category", mode="before")
    @classmethod
    def _not_null_and_trimmed(cls, value: Any) -> Any:
        return _strip_text(_reject_null(value))
