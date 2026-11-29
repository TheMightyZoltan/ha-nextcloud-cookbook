# Nextcloud Cookbook for Home Assistant

Browse the recipes in a [Nextcloud Cookbook](https://apps.nextcloud.com/apps/cookbook)
from a Home Assistant dashboard. Read-only: recipes are still added and edited in Nextcloud.

It ships three things:

- **An integration** (`nextcloud_cookbook`) that keeps the recipe list in memory
  (refreshed every 15 minutes) and answers two actions.
- **A dashboard card**, `custom:cookbook-card`, registered automatically — no
  separate resource to add.
- **A photo proxy** that fetches recipe photos with the integration's
  credentials and shrinks them to the width the screen asks for.

[LighterHA](https://github.com/TheMightyZoltan/LighterHA) renders the same card
natively, so it works on wall tablets far too old for the real frontend.

## Install

**HACS:** add `https://github.com/TheMightyZoltan/ha-nextcloud-cookbook` as a
custom repository (type *Integration*), install **Nextcloud Cookbook**, and
restart Home Assistant.

**Manually:** copy `custom_components/nextcloud_cookbook` into your Home
Assistant `config/custom_components/` and restart.

Needs Home Assistant 2025.2 or newer (the integration's own icon shows from 2026.3).

Then **Settings → Devices & services → Add integration → Nextcloud Cookbook**:

| Field | |
|---|---|
| Nextcloud address | e.g. `http://192.168.1.10` or `https://cloud.example.com` |
| User name | the Nextcloud user whose cookbook to show |
| App password | create one in Nextcloud: Personal settings → Security → Devices & sessions |

The user's cookbook folder (Cookbook → Settings) must point at the recipes. A
dedicated Nextcloud user that only has the recipe folder shared to it works well.

## The card

```yaml
type: custom:cookbook-card
title: Recipes          # optional
category: Soups         # optional starting category
language: hu            # optional; defaults to Home Assistant's language (en, hu)
config_entry_id: ...    # optional, only if you set up more than one cookbook
```

Search (accents ignored), category chips with counts, a photo grid, and a
recipe view with times, servings, ingredients you can tick off and numbered
steps you can mark done. Works well in a `panel` view.

## Entities

| Entity | |
|---|---|
| `sensor.*_recipes` | number of recipes; `categories` attribute with counts |
| `sensor.*_recipe_of_the_day` | a recipe picked per day, with its photo as the entity picture |
| `button.*_reload_recipes` | reload the list from Nextcloud now |

Recipe text is never stored in Home Assistant's history.

## Actions

Both return data (call them with a response variable in scripts).

**`nextcloud_cookbook.search`** — `query`, `category` (`*` = uncategorised),
`keyword`, `limit` (0 = all), `offset`. Returns
`{total, offset, recipes: [{id, name, category, keywords, date_modified, thumb}], categories: [{name, count}]}`.

**`nextcloud_cookbook.get_recipe`** — `recipe_id`, optional `image_width`.
Returns `{id, name, description, category, keywords, yield, prep_minutes,
cook_minutes, total_minutes, ingredients, instructions, tools, nutrition, url,
web_url, image, thumb}`. Instruction lines starting with `## ` are section headings.

## Photos

`/api/nextcloud_cookbook/image/<entry_id>/<recipe_id>?size=thumb|full&w=<px>`
accepts either a normal authenticated request or the `token` included in the
URLs the actions return. The token is regenerated on every restart. Resized
photos are cached in memory (up to 48 MB).

## Licence

MIT
