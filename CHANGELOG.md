# Changelog

All notable changes to Greenhouse Lab are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). Only v0.3.0 was published as a GitHub
release before 0.6.0; the 0.4.0 and 0.5.0 entries are reconstructed from the
merge history.

## [Unreleased]

### Added
- Template library in `templates/`: eleven greenhouse and sunspace models saved at
  OpenStudio 3.10, each with a preconfigured `workflow.osw`, bilingual READMEs, a
  preview and annual results checked on OpenStudio 3.11 and 3.10. Sourced tables
  of covers, crop setpoints, screens, infiltration, materials and form dimensions
  in `templates/data/`.
- Greenhouse Geometry measure: lean-to, gable, Quonset, gothic and Venlo houses
  from their dimensions, one convex zone per span, Kiva floors and vents.
- Greenhouse Preset measure: cover, crop setpoints, infiltration class, night
  screen and solar distribution for your own geometry.
- Docs: a template gallery with one ZIP per template, and a greenhouse modelling
  guide mapped to open Unmet Hours questions, in English and Persian.
- Companion app as a real application: it opens in its own Edge or Chrome app-mode
  window (`--browser` for the normal browser) with a sidebar, status bar, light/dark
  themes and English/Persian. Home with recent projects and optional templates, a
  five-step study guide (model and weather, Model Doctor check, Recommended / Tutorial /
  Custom settings, run with live log and error explanation, Performance Report inside
  the app), Settings (OpenStudio path, results folder, language, theme, per-user
  shortcuts) and About with a manual update check.
- Companion app: Start from a template uses `templates/catalog.json` (hash-checked models); `templates/` ships in the Windows bundle and the wheel, and the wheel carries all six measures.
- Windows launcher: random free port, ready file, Edge app window with its own profile,
  single instance, clean shutdown, application icon and version information.
- Security: a per-run session token (one-time URL, HttpOnly SameSite=Strict cookie),
  per-kind upload limits, read-only user paths, a Content-Security-Policy and tests for
  the token, Host, Origin and shutdown handling.
- The release build also makes `greenhouse_lab-<version>-py3-none-any.whl`, so
  `uvx --from <wheel> openstudio-greenhouse-lab` starts the app without the exe.

## [0.6.0] - 2026-12-12

### Added
- Thermal Mass and Shade: optional `winter_exchange`, a ZoneMixing pair
  that moves air between the sunspace and the adjoining zone in winter (#14).
- The 3D model shows the greenhouse glass roof, exterior roller shades, a
  Winter/Summer switch with transfer openings and air-flow loops, true sun paths
  for each season, and the BESTEST validation view joined to the same scene (#12).
- Studio 01 3D model: a switch for each part (water barrels, shade, summer vent,
  winter exchange) and a panel with the simulated effect of every combination on
  the sunspace and the Studio, for winter, summer and the whole year. The data come
  from 16 annual runs, `tools/models/run_scenarios.py` (#15).
- Thermal Mass and Shade: `shade_control` (`schedule` or `temperature`) and
  `shade_setpoint_c`. With `temperature` the shade deploys only while the sunspace
  is above the setpoint, inside its season and hours. The default is unchanged (#16).
- Recommended settings: a 119-run optimization of all four parts on Studio 01 in
  Rasht (`tools/models/optimize.py`). Hours above 35 °C fall from 741 to 39 and the
  peak from 58.7 to 36.7 °C, with less Studio heating plus cooling. Superseded by
  the automatic profile below. A new docs page
  explains it, and the 3D model has an Optimized profile (#16).
- Automatic control with no calendar dates (#17):
  - Thermal Mass and Shade `shade_control = automatic`: an EMS controller closes
    the shade when the sunspace is hot and the adjoining room doesn't need the heat,
    with a deadband and a minimum hold.
  - Summer Window `season_mode = all_year`, with an optional room-heat guard.
  - `exchange_season = all_year`.
- The Optimized profile is fully automatic: 40 h above 35 °C (tutorial 741 h) and
  2,237 kWh of Studio heating plus cooling (tutorial 2,494 kWh) (#17).
- `CHANGELOG.md`, a test that keeps every version string in step, and
  `tools/releases/build_release.py`, a reproducible build of all release assets.

### Changed
- Studio 01 is physically plausible: a glazed, south-sloping lean-to roof and a
  realistic north window. All lesson numbers, the world-city data and the sample
  reports were re-run (#11).
- The Performance Report appears as "Greenhouse Lab Performance Report" in
  OpenStudio's Results Summary (#13).

### Fixed
- Docs pages no longer scroll sideways on phones: long inline code wraps.

## [0.5.0] - 2026-12-11

### Added
- The site moved to Next.js and Fumadocs with English and Persian pages, a world
  city comparison, an illustrated OpenStudio tutorial and a downloads page (#10).
- Measures v0.5.0 and security fixes (#10).

## [0.4.0] - 2026-12-11

### Added
- One-command installer for the native measures into OpenStudio Application, with
  backups of earlier releases, plus an OpenStudio setup helper (#8, #9).
- Thermal review: compare greenhouse temperatures with room loads (#7).

## [0.3.0] - 2026-12-11

### Added
- Greenhouse Lab for OpenStudio under the MIT license: the Performance Report,
  Window Control and Persian Sunspace Retrofit measures, the Studio 01 teaching
  kit, an illustrated bilingual course and the local CSV workspace (#1 to #6).
- The optional Windows companion app with an embedded CPython 3.13 runtime.

## [0.2.0] - 2026-12-11

### Added
- OpenStudio Toolkit: the first local analysis server, simulation bridge, charts
  and offline reports (draft release, not published).

[0.6.0]: https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/compare/v0.3.0...v0.6.0
[0.3.0]: https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/releases/tag/v0.3.0
