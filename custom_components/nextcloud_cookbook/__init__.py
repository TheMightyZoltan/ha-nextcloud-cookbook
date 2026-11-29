"""Nextcloud Cookbook: browse your Nextcloud recipes from Home Assistant."""

from __future__ import annotations

import logging
import secrets
from pathlib import Path

import voluptuous as vol

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.const import CONF_PASSWORD, CONF_URL, CONF_USERNAME, Platform
from homeassistant.core import (
    HomeAssistant,
    ServiceCall,
    ServiceResponse,
    SupportsResponse,
)
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .api import CookbookApi, CookbookError
from .const import (
    ATTR_CATEGORY,
    ATTR_CONFIG_ENTRY_ID,
    ATTR_IMAGE_WIDTH,
    ATTR_KEYWORD,
    ATTR_LIMIT,
    ATTR_OFFSET,
    ATTR_QUERY,
    ATTR_RECIPE_ID,
    CARD_FILENAME,
    CARD_URL_BASE,
    CONF_IMAGE_TOKEN,
    CONF_VERIFY_SSL,
    DOMAIN,
    SERVICE_GET_RECIPE,
    SERVICE_SEARCH,
)
from .coordinator import CookbookCoordinator
from .view import CookbookImageView

_LOGGER = logging.getLogger(__name__)

PLATFORMS = [Platform.BUTTON, Platform.SENSOR]

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

type CookbookConfigEntry = ConfigEntry[CookbookCoordinator]

SEARCH_SCHEMA = vol.Schema(
    {
        vol.Optional(ATTR_CONFIG_ENTRY_ID): cv.string,
        vol.Optional(ATTR_QUERY, default=""): vol.Any(None, cv.string),
        vol.Optional(ATTR_CATEGORY): vol.Any(None, cv.string),
        vol.Optional(ATTR_KEYWORD): vol.Any(None, cv.string),
        vol.Optional(ATTR_LIMIT, default=0): vol.All(vol.Coerce(int), vol.Range(min=0, max=5000)),
        vol.Optional(ATTR_OFFSET, default=0): vol.All(vol.Coerce(int), vol.Range(min=0)),
    }
)

GET_RECIPE_SCHEMA = vol.Schema(
    {
        vol.Optional(ATTR_CONFIG_ENTRY_ID): cv.string,
        vol.Required(ATTR_RECIPE_ID): vol.All(vol.Coerce(str), vol.Match(r"^\d+$")),
        vol.Optional(ATTR_IMAGE_WIDTH): vol.All(vol.Coerce(int), vol.Range(min=64, max=1600)),
    }
)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the card, the image proxy and the services once."""
    integration = await async_get_integration(hass, DOMAIN)
    card = Path(__file__).parent / "frontend" / CARD_FILENAME
    url = f"{CARD_URL_BASE}/{CARD_FILENAME}"
    await hass.http.async_register_static_paths(
        [StaticPathConfig(url, str(card), cache_headers=False)]
    )
    # The version query makes browsers fetch the new card after an update.
    add_extra_js_url(hass, f"{url}?v={integration.version}")

    hass.http.register_view(CookbookImageView(hass))

    def _coordinator(call: ServiceCall) -> CookbookCoordinator:
        entry_id = call.data.get(ATTR_CONFIG_ENTRY_ID)
        entries = [
            e
            for e in hass.config_entries.async_entries(DOMAIN)
            if e.state is ConfigEntryState.LOADED and (not entry_id or e.entry_id == entry_id)
        ]
        if not entries:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="not_loaded"
            )
        return entries[0].runtime_data

    async def _search(call: ServiceCall) -> ServiceResponse:
        coordinator = _coordinator(call)
        return coordinator.search(
            query=call.data.get(ATTR_QUERY) or "",
            category=call.data.get(ATTR_CATEGORY),
            keyword=call.data.get(ATTR_KEYWORD),
            limit=call.data[ATTR_LIMIT],
            offset=call.data[ATTR_OFFSET],
        )

    async def _get_recipe(call: ServiceCall) -> ServiceResponse:
        coordinator = _coordinator(call)
        try:
            return await coordinator.recipe(
                call.data[ATTR_RECIPE_ID], call.data.get(ATTR_IMAGE_WIDTH)
            )
        except CookbookError as err:
            raise HomeAssistantError(f"Could not load recipe: {err}") from err

    hass.services.async_register(
        DOMAIN, SERVICE_SEARCH, _search, schema=SEARCH_SCHEMA,
        supports_response=SupportsResponse.ONLY,
    )
    hass.services.async_register(
        DOMAIN, SERVICE_GET_RECIPE, _get_recipe, schema=GET_RECIPE_SCHEMA,
        supports_response=SupportsResponse.ONLY,
    )
    return True


async def async_setup_entry(hass: HomeAssistant, entry: CookbookConfigEntry) -> bool:
    if not entry.data.get(CONF_IMAGE_TOKEN):
        # Kept across restarts so browsers can keep their cached photos.
        hass.config_entries.async_update_entry(
            entry, data={**entry.data, CONF_IMAGE_TOKEN: secrets.token_urlsafe(24)}
        )
    api = CookbookApi(
        async_get_clientsession(hass, verify_ssl=entry.data.get(CONF_VERIFY_SSL, True)),
        entry.data[CONF_URL],
        entry.data[CONF_USERNAME],
        entry.data[CONF_PASSWORD],
        entry.data.get(CONF_VERIFY_SSL, True),
    )
    coordinator = CookbookCoordinator(hass, entry, api)
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: CookbookConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
