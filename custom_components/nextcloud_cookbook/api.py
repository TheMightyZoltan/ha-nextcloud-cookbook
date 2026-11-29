"""Small async client for the Nextcloud Cookbook app's REST API (v1)."""

from __future__ import annotations

import logging
from typing import Any
from urllib.parse import quote

import aiohttp

_LOGGER = logging.getLogger(__name__)

TIMEOUT = aiohttp.ClientTimeout(total=30)


class CookbookError(Exception):
    """Talking to Nextcloud failed."""


class CookbookAuthError(CookbookError):
    """Nextcloud rejected the credentials."""


class CookbookApi:
    """Read-only access to one Nextcloud user's cookbook."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        url: str,
        username: str,
        password: str,
        verify_ssl: bool = True,
    ) -> None:
        self._session = session
        self._base = url.rstrip("/") + "/index.php/apps/cookbook"
        self._auth = aiohttp.BasicAuth(username, password)
        self._ssl = None if verify_ssl else False

    async def _request(self, path: str, *, raw: bool = False, params=None) -> Any:
        url = self._base + path
        headers = {
            # Nextcloud treats requests without this as browser requests and may
            # demand a CSRF token or redirect to the login page.
            "OCS-APIRequest": "true",
            "Accept": "image/jpeg, image/*;q=0.8" if raw else "application/json",
        }
        try:
            async with self._session.get(
                url,
                auth=self._auth,
                headers=headers,
                params=params,
                ssl=self._ssl,
                timeout=TIMEOUT,
                allow_redirects=False,
            ) as resp:
                if resp.status in (401, 403):
                    raise CookbookAuthError(f"Nextcloud refused the login ({resp.status})")
                if resp.status in (301, 302, 303, 307, 308):
                    # Usually the login page: the app password is wrong or revoked.
                    raise CookbookAuthError("Nextcloud redirected to its login page")
                if resp.status == 404:
                    raise CookbookError(f"Not found: {path}")
                if resp.status == 406:
                    # Cookbook answers 406 when a recipe has no image.
                    return None
                if resp.status >= 400:
                    raise CookbookError(f"HTTP {resp.status} from {path}")
                if raw:
                    return await resp.read()
                return await resp.json(content_type=None)
        except (aiohttp.ClientError, TimeoutError) as err:
            raise CookbookError(f"Cannot reach Nextcloud: {err}") from err

    async def version(self) -> dict:
        return await self._request("/api/version")

    async def recipes(self) -> list[dict]:
        data = await self._request("/api/v1/recipes")
        if not isinstance(data, list):
            raise CookbookError("Unexpected recipe list format")
        return data

    async def categories(self) -> list[dict]:
        data = await self._request("/api/v1/categories")
        return data if isinstance(data, list) else []

    async def recipe(self, recipe_id: int | str) -> dict:
        data = await self._request(f"/api/v1/recipes/{quote(str(recipe_id))}")
        if not isinstance(data, dict):
            raise CookbookError("Unexpected recipe format")
        return data

    async def image(self, recipe_id: int | str, size: str) -> bytes | None:
        """size is one of full, thumb (256 px) or thumb16."""
        return await self._request(
            f"/api/v1/recipes/{quote(str(recipe_id))}/image",
            raw=True,
            params={"size": size},
        )
