"""Constants for the Nextcloud Cookbook integration."""

from datetime import timedelta

DOMAIN = "nextcloud_cookbook"

CONF_IMAGE_TOKEN = "image_token"
CONF_VERIFY_SSL = "verify_ssl"

DEFAULT_SCAN_INTERVAL = timedelta(minutes=15)

# Where the bundled Lovelace card is served from.
CARD_URL_BASE = "/nextcloud_cookbook_static"
CARD_FILENAME = "cookbook-card.js"

# The image proxy. {entry_id}/{recipe_id}, plus ?size=&w=&token=
IMAGE_URL = "/api/nextcloud_cookbook/image/{entry_id}/{recipe_id}"

SERVICE_SEARCH = "search"
SERVICE_GET_RECIPE = "get_recipe"

ATTR_CONFIG_ENTRY_ID = "config_entry_id"
ATTR_QUERY = "query"
ATTR_CATEGORY = "category"
ATTR_KEYWORD = "keyword"
ATTR_LIMIT = "limit"
ATTR_OFFSET = "offset"
ATTR_RECIPE_ID = "recipe_id"
ATTR_IMAGE_WIDTH = "image_width"
