# Public Extension Catalog (`ui/src/platform/extensions/catalog/`)

Each subfolder holds one curated extension catalog entry shipped in public ACC builds (`--mode hub` and OSS exports):

```text
<id>/
  catalog.yaml   # Marketplace metadata, card tagline, and optional listing overview/assets
  ui/            # Optional hero.svg / logo.svg (must be registered in ui/asset-register.json)
```

Optional internal-only extensions live under `ui/src/_internal/extensions/catalog/<id>/` with the identical layout.

## Promoting an extension from internal to public

1. Move its catalog folder:
   ```sh
   git mv ui/src/_internal/extensions/catalog/<id> ui/src/platform/extensions/catalog/<id>
   ```
2. Register any SVGs or binary assets in `<id>/ui/` in `ui/asset-register.json` (`npm run check:assets`).
