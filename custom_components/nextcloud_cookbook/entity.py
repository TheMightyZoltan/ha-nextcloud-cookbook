"""Shared entity base."""

from __future__ import annotations

from homeassistant.const import CONF_URL, CONF_USERNAME
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import CookbookCoordinator


class CookbookEntity(CoordinatorEntity[CookbookCoordinator]):
    _attr_has_entity_name = True

    def __init__(self, coordinator: CookbookCoordinator, key: str) -> None:
        super().__init__(coordinator)
        entry = coordinator.config_entry
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_translation_key = key
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name="Nextcloud Cookbook",
            manufacturer="Nextcloud",
            model=f"Cookbook ({entry.data[CONF_USERNAME]})",
            configuration_url=entry.data[CONF_URL] + "/index.php/apps/cookbook/",
            entry_type=DeviceEntryType.SERVICE,
        )
