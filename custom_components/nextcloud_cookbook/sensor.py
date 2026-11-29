"""Recipe count and recipe-of-the-day sensors."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from homeassistant.components.sensor import SensorEntity, SensorStateClass
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.event import async_track_time_change

from . import CookbookConfigEntry
from .entity import CookbookEntity


async def async_setup_entry(
    hass: HomeAssistant,
    entry: CookbookConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    coordinator = entry.runtime_data
    async_add_entities([RecipeCountSensor(coordinator), RecipeOfTheDaySensor(coordinator)])


class RecipeCountSensor(CookbookEntity, SensorEntity):
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_native_unit_of_measurement = "recipes"
    _attr_icon = "mdi:book-open-variant"
    # The category list can be long and changes rarely; keep it out of history.
    _unrecorded_attributes = frozenset({"categories"})

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "recipes")

    @property
    def native_value(self) -> int | None:
        return len(self.coordinator.data.recipes) if self.coordinator.data else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        if not self.coordinator.data:
            return {}
        return {"categories": {c["name"]: c["count"] for c in self.coordinator.data.categories}}


class RecipeOfTheDaySensor(CookbookEntity, SensorEntity):
    _attr_icon = "mdi:chef-hat"
    _unrecorded_attributes = frozenset({"entity_picture", "keywords"})

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "recipe_of_the_day")

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()

        @callback
        def _midnight(_now: datetime) -> None:
            self.async_write_ha_state()

        self.async_on_remove(
            async_track_time_change(self.hass, _midnight, hour=0, minute=0, second=5)
        )

    @property
    def _pick(self) -> dict | None:
        return self.coordinator.recipe_of_the_day()

    @property
    def native_value(self) -> str | None:
        pick = self._pick
        return pick["name"][:255] if pick else None

    @property
    def entity_picture(self) -> str | None:
        pick = self._pick
        if not pick:
            return None
        return self.coordinator.image_url(pick["id"], "full", 512, pick.get("date_modified"))

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        pick = self._pick
        if not pick:
            return {}
        return {
            "recipe_id": pick["id"],
            "category": pick["category"],
            "keywords": pick["keywords"],
        }
