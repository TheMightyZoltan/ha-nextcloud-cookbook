"""Turn Cookbook's schema.org JSON into the flat shapes the cards use."""

from __future__ import annotations

import re
import unicodedata
from typing import Any

_DURATION = re.compile(
    r"^P(?:(?P<d>\d+(?:\.\d+)?)D)?"
    r"(?:T(?:(?P<h>\d+(?:\.\d+)?)H)?(?:(?P<m>\d+(?:\.\d+)?)M)?(?:(?P<s>\d+(?:\.\d+)?)S)?)?$",
    re.IGNORECASE,
)


def fold(text: str) -> str:
    """Lower-case and strip accents, so "tojas" finds "Tojásos"."""
    norm = unicodedata.normalize("NFKD", text or "")
    return "".join(c for c in norm if not unicodedata.combining(c)).casefold()


def duration_minutes(value: Any) -> int | None:
    """PT1H30M -> 90. Returns None for missing or zero durations."""
    if not isinstance(value, str) or not value:
        return None
    m = _DURATION.match(value.strip())
    if not m:
        return None
    total = (
        float(m.group("d") or 0) * 1440
        + float(m.group("h") or 0) * 60
        + float(m.group("m") or 0)
        + float(m.group("s") or 0) / 60
    )
    minutes = int(round(total))
    return minutes or None


def keywords_list(value: Any) -> list[str]:
    if isinstance(value, list):
        items = value
    elif isinstance(value, str):
        items = value.split(",")
    else:
        return []
    return [str(k).strip() for k in items if str(k).strip()]


def _text_list(value: Any) -> list[str]:
    """Flatten strings / HowToStep / HowToSection / ItemList into plain strings."""
    out: list[str] = []
    if value is None:
        return out
    if isinstance(value, str):
        return [s.strip() for s in value.split("\n") if s.strip()]
    if isinstance(value, dict):
        kind = value.get("@type")
        if kind == "HowToSection" or "itemListElement" in value:
            name = value.get("name")
            if name and kind == "HowToSection":
                out.append(f"## {name}")
            out.extend(_text_list(value.get("itemListElement")))
            return out
        text = value.get("text") or value.get("name")
        return [str(text).strip()] if text else []
    if isinstance(value, list):
        for item in value:
            out.extend(_text_list(item))
    return out


def summary(item: dict, image_url) -> dict:
    """One entry of the recipe list."""
    rid = str(item.get("recipe_id") or item.get("id") or "")
    return {
        "id": rid,
        "name": item.get("name") or "",
        "category": item.get("category") or "",
        "keywords": keywords_list(item.get("keywords")),
        "date_modified": item.get("dateModified"),
        "thumb": image_url(rid, "thumb", None, item.get("dateModified")),
    }


def detail(data: dict, image_url, image_width: int | None) -> dict:
    """A full recipe."""
    rid = str(data.get("id") or data.get("recipe_id") or "")
    nutrition = data.get("nutrition")
    if isinstance(nutrition, dict):
        nutrition = {
            k: v for k, v in nutrition.items() if not k.startswith("@") and v not in (None, "")
        }
    else:
        nutrition = {}
    image = data.get("image")
    version = data.get("dateModified")
    return {
        "id": rid,
        "name": data.get("name") or "",
        "description": (data.get("description") or "").strip(),
        "category": data.get("recipeCategory") or "",
        "keywords": keywords_list(data.get("keywords")),
        "yield": data.get("recipeYield"),
        "prep_minutes": duration_minutes(data.get("prepTime")),
        "cook_minutes": duration_minutes(data.get("cookTime")),
        "total_minutes": duration_minutes(data.get("totalTime")),
        "ingredients": _text_list(data.get("recipeIngredient")),
        "instructions": _text_list(data.get("recipeInstructions")),
        "tools": _text_list(data.get("tool")),
        "nutrition": nutrition,
        "url": data.get("url") or "",
        "date_modified": data.get("dateModified"),
        "image": image_url(rid, "full", image_width, version) if image else None,
        "thumb": image_url(rid, "thumb", None, version) if image else None,
    }
