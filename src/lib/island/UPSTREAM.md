# Upstream attribution

The engine in this directory is vendored from [opencoredev/islandcn](https://github.com/opencoredev/islandcn), specifically its `lib/island/` engine.

- Upstream project: https://github.com/opencoredev/islandcn
- Upstream license: MIT
- Copyright notice: Copyright (c) 2026 Leo
- Local integration: the source engine is kept in this directory; the application mounts its provider around the public-site app only. The visual island and event adapters are intentionally added in later stages.

The upstream MIT license is retained in [LICENSE](./LICENSE). Keep that notice with the copied engine when modifying or redistributing these files.

## Preset layout specs (2026-12-12)

The app-shell expanded cards follow the measured layout specs of the
upstream presets in `components/islandcn/` (same project, same MIT
license): `now-playing-activity`, `call-activity`, `upload-activity`,
`media-row`, `recording-activity`, `battery-activity`, `level-meter`,
`linear-progress`, `island-text` and `theme`. No preset source files are
vendored; their dimensions, type sizes and accent colours are translated
into the site's own CSS under the `data-qz-island-presets="app"` scope in
the `Qianzhi*Island*.css` / `MusicIsland.css` sheets, and the progress
ring / battery glyph are re-drawn locally. The website keeps the
previous card layout.
