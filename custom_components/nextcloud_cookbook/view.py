"""Serves recipe photos from Nextcloud, resized, to Home Assistant users.

Nextcloud needs credentials the browser doesn't have, and a full recipe photo
is often several megabytes, which an old wall tablet chokes on. So photos go
through here: fetched with the integration's app password, shrunk to the width
the card asks for, and kept in a small in-memory cache.
"""

from __future__ import annotations

import hmac
import io
import logging
from collections import OrderedDict

from aiohttp import web

from homeassistant.components.http import KEY_AUTHENTICATED, HomeAssistantView
from homeassistant.core import HomeAssistant

from .api import CookbookError
from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

CACHE_BYTES = 48 * 1024 * 1024
MIN_W, MAX_W = 64, 1600
SIZES = ("thumb", "full")


class _ByteLRU:
    def __init__(self, limit: int) -> None:
        self._limit = limit
        self._used = 0
        self._items: OrderedDict[tuple, bytes] = OrderedDict()

    def get(self, key):
        val = self._items.get(key)
        if val is not None:
            self._items.move_to_end(key)
        return val

    def put(self, key, val: bytes) -> None:
        if len(val) > self._limit // 4:
            return
        if key in self._items:
            self._used -= len(self._items.pop(key))
        self._items[key] = val
        self._used += len(val)
        while self._used > self._limit and self._items:
            _, old = self._items.popitem(last=False)
            self._used -= len(old)


def _resize(data: bytes, width: int) -> bytes:
    try:
        from PIL import Image, ImageOps  # noqa: PLC0415 - Pillow ships with HA
    except ImportError:
        return data
    with Image.open(io.BytesIO(data)) as img:
        img = ImageOps.exif_transpose(img)
        if img.width <= width:
            if img.format == "JPEG":
                return data
            target = img
        else:
            height = max(1, round(img.height * width / img.width))
            target = img.resize((width, height), Image.Resampling.LANCZOS)
        if target.mode not in ("RGB", "L"):
            target = target.convert("RGB")
        out = io.BytesIO()
        target.save(out, "JPEG", quality=82, optimize=True, progressive=True)
        return out.getvalue()


class CookbookImageView(HomeAssistantView):
    """GET /api/nextcloud_cookbook/image/{entry_id}/{recipe_id}"""

    url = "/api/nextcloud_cookbook/image/{entry_id}/{recipe_id}"
    name = "api:nextcloud_cookbook:image"
    # Checked below instead: either a normal signed-in request (e.g. LighterHA
    # with its bearer token) or the integration's image token in the query.
    requires_auth = False

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._cache = _ByteLRU(CACHE_BYTES)

    async def get(self, request: web.Request, entry_id: str, recipe_id: str) -> web.Response:
        entry = self.hass.config_entries.async_get_entry(entry_id)
        if entry is None or entry.domain != DOMAIN or not hasattr(entry, "runtime_data"):
            return web.Response(status=404)
        coordinator = entry.runtime_data

        if not request.get(KEY_AUTHENTICATED):
            token = request.query.get("token", "")
            if not hmac.compare_digest(token.encode(), coordinator.image_token.encode()):
                return web.Response(status=401)

        if not recipe_id.isdigit():
            return web.Response(status=400)
        size = request.query.get("size", "thumb")
        if size not in SIZES:
            return web.Response(status=400)
        try:
            width = int(request.query.get("w", "0"))
        except ValueError:
            width = 0
        if width:
            width = max(MIN_W, min(MAX_W, width))
        elif size == "full":
            width = 1024

        version = request.query.get("v", "")
        key = (entry_id, recipe_id, size, width, version)
        body = self._cache.get(key)
        if body is None:
            try:
                raw = await coordinator.api.image(recipe_id, size)
            except CookbookError as err:
                _LOGGER.debug("Image %s/%s failed: %s", recipe_id, size, err)
                return web.Response(status=502)
            if not raw:
                return web.Response(status=404)
            body = raw
            if size == "full" and width:
                try:
                    body = await self.hass.async_add_executor_job(_resize, raw, width)
                except Exception:  # noqa: BLE001 - a broken image must not 500
                    _LOGGER.debug("Could not resize image for recipe %s", recipe_id)
                    body = raw
            self._cache.put(key, body)

        return web.Response(
            body=body,
            content_type="image/jpeg",
            headers={"Cache-Control": "private, max-age=604800" if version else "private, max-age=3600"},
        )
