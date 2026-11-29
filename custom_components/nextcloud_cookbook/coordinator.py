"""Keeps the recipe list in memory and serves searches and recipes from it."""

from __future__ import annotations

import logging
import secrets
from dataclasses import dataclass, field
from datetime import date
from typing import Any
from urllib.parse import urlencode

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import CookbookApi, CookbookAuthError, CookbookError
from .const import CONF_IMAGE_TOKEN, DEFAULT_SCAN_INTERVAL, DOMAIN, IMAGE_URL
from .model import detail, fold, summary

_LOGGER = logging.getLogger(__name__)

UNCATEGORIZED = "*"


@dataclass
class CookbookData:
    recipes: list[dict] = field(default_factory=list)
    by_id: dict[str, dict] = field(default_factory=dict)
    categories: list[dict] = field(default_factory=list)


class CookbookCoordinator(DataUpdateCoordinator[CookbookData]):
    """Polls the recipe list; recipes themselves are fetched on demand."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, api: CookbookApi) -> None:
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=DOMAIN,
            update_interval=DEFAULT_SCAN_INTERVAL,
        )
        self.api = api
        # Handed out inside image URLs so a plain <img> can load them without an
        # Authorization header. Only signed-in users ever see it (through the
        # services or entity attributes). Stored in the entry so it survives
        # restarts and browsers keep their cached photos.
        self.image_token = entry.data.get(CONF_IMAGE_TOKEN) or secrets.token_urlsafe(24)
        self._detail_cache: dict[str, tuple[Any, dict]] = {}

    # ------------------------------------------------------------------ list

    async def _async_update_data(self) -> CookbookData:
        try:
            raw = await self.api.recipes()
        except CookbookAuthError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except CookbookError as err:
            raise UpdateFailed(str(err)) from err

        recipes = [summary(r, self.image_url) for r in raw]
        recipes = [r for r in recipes if r["id"]]
        recipes.sort(key=lambda r: fold(r["name"]))
        for r in recipes:
            r["_fold"] = fold(" ".join([r["name"], r["category"], *r["keywords"]]))

        counts: dict[str, int] = {}
        for r in recipes:
            name = r["category"] or UNCATEGORIZED
            counts[name] = counts.get(name, 0) + 1
        categories = [
            {"name": n, "count": c}
            for n, c in sorted(counts.items(), key=lambda kv: (kv[0] == UNCATEGORIZED, fold(kv[0])))
        ]

        by_id = {r["id"]: r for r in recipes}
        # Forget cached recipes that were deleted or changed.
        for rid in list(self._detail_cache):
            if rid not in by_id or by_id[rid]["date_modified"] != self._detail_cache[rid][0]:
                del self._detail_cache[rid]

        return CookbookData(recipes=recipes, by_id=by_id, categories=categories)

    # ------------------------------------------------------------------ urls

    def image_url(
        self, recipe_id: str, size: str, width: int | None = None, version: Any = None
    ) -> str:
        params: dict[str, Any] = {"size": size}
        if width:
            params["w"] = int(width)
        if version:
            # Changes when the recipe is edited, so browsers drop stale images.
            params["v"] = str(version)
        params["token"] = self.image_token
        path = IMAGE_URL.format(entry_id=self.config_entry.entry_id, recipe_id=recipe_id)
        return f"{path}?{urlencode(params)}"

    # ------------------------------------------------------------------ queries

    def search(
        self,
        query: str = "",
        category: str | None = None,
        keyword: str | None = None,
        limit: int = 0,
        offset: int = 0,
    ) -> dict:
        items = self.data.recipes if self.data else []
        if category:
            want = "" if category == UNCATEGORIZED else category
            items = [r for r in items if r["category"] == want]
        if keyword:
            k = fold(keyword)
            items = [r for r in items if any(fold(x) == k for x in r["keywords"])]
        words = fold(query).split()
        if words:
            items = [r for r in items if all(w in r["_fold"] for w in words)]

        total = len(items)
        if offset:
            items = items[offset:]
        if limit:
            items = items[:limit]
        today = self.recipe_of_the_day()
        return {
            "total": total,
            "recipe_of_the_day": (
                {k: v for k, v in today.items() if not k.startswith("_")} if today else None
            ),
            "offset": offset,
            "recipes": [{k: v for k, v in r.items() if not k.startswith("_")} for r in items],
            "categories": self.data.categories if self.data else [],
        }

    async def recipe(self, recipe_id: str, image_width: int | None = None) -> dict:
        recipe_id = str(recipe_id)
        stub = self.data.by_id.get(recipe_id) if self.data else None
        cached = self._detail_cache.get(recipe_id)
        if cached and stub and cached[0] == stub.get("date_modified"):
            raw = cached[1]
        else:
            try:
                raw = await self.api.recipe(recipe_id)
            except CookbookAuthError as err:
                self.config_entry.async_start_reauth(self.hass)
                raise CookbookError(str(err)) from err
            self._detail_cache[recipe_id] = (raw.get("dateModified"), raw)
        result = detail(raw, self.image_url, image_width)
        base = self.config_entry.data["url"].rstrip("/")
        result["web_url"] = f"{base}/index.php/apps/cookbook/#/recipe/{recipe_id}"
        return result

    def recipe_of_the_day(self, day: date | None = None) -> dict | None:
        """Same pick all day, different tomorrow; stable while the list is."""
        if not self.data or not self.data.recipes:
            return None
        day = day or date.today()
        ordered = sorted(self.data.recipes, key=lambda r: r["id"])
        idx = (day.toordinal() * 2654435761) % len(ordered)
        return ordered[idx]
