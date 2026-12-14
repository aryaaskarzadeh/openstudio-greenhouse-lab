# Changelog

All notable changes to Greenhouse Lab are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). Only v0.3.0 was published as a GitHub
release before 0.6.0; the 0.4.0 and 0.5.0 entries are reconstructed from the
merge history.

## [Unreleased]

### Summer Window on any model
- Summer Window lists every exterior window, glass door and skylight of a thermal zone, not
  only `OperableWindow`, so it works on models from SketchUp and other tools, which mostly have
  fixed windows. Each choice shows its zone, type and area, operable windows first.
- A new choice per zone, `All windows in <zone>`, opens the vent over the total area of the
  zone's exterior windows (`fraction` and `clear_area_m2` apply to that total), facing their
  area-weighted mean direction.
- A fixed window is used as an equivalent opening: its type and geometry are not changed, and
  the run log says which windows and what area were used. A model with no exterior window gets
  a clear error.
- Workflows that name a window, such as `East Vent`, run unchanged (the choice value is still
  the window name; only the label is new).
- Model Doctor accepts fixed windows and whole-zone choices for Summer Window, and checks a
  vent against all exterior windows of its zone. The companion app's vent list has the same
  windows and the whole-zone choice.

### Fixed
- Model Doctor: two sunspaces with different shade modes (automatic in one, schedule or
  temperature in the other) no longer give a false `ems-autoshade-incomplete` error or
  `ems-autoshade-control-type` warning; each automatic shade is checked against the windows
  of its own zone.
- Model Doctor: a greenhouse zone whose infiltration is leakage-area or flow-coefficient
  is no longer reported as having no infiltration (`infiltration-none`).
- Model Doctor: a check that crashes is now a warning (`check-failed`), not info, so a
  broken check can never look like a clean model; its backtrace goes to the run log.
- Model Doctor: a `check_zone` that no longer exists (zone renamed or deleted) gives the new
  `check-zone-missing` warning and falls back to the automatic choice, instead of
  "No zone has exterior glazing".
- Summer Window is first applied to a copy of the model, like the other model measures:
  an error late in the change no longer leaves a stray schedule and vent object behind.
- Performance Report: the summary JSON of the report rounds and sums exactly like the
  values the measure registers (Ruby `round(2)` and compensated summation), so the two
  can no longer differ in the last digit, for example -3.13 against -3.12.
- Performance Report: an error while reading the model for the output requests only warns
  and keeps the standard requests, instead of stopping the simulation.
- Model Doctor: Persian messages no longer carry English fragments (the conditioning
  reasons, the Winter Exchange details and the missing EMS parts are translated).
- Model Doctor: a workflow step that the OSW skips (`__SKIP__`) is no longer checked.

### Changed
- Every measure lists the values it registers in the `<outputs>` of its measure.xml (from a
  new `outputs` method), so PAT and analysis tools can find them. Model Doctor also registers
  `doctor_info`. The area and volume values keep the names OpenStudio already gave them in
  the results (`clear_area_m_2`, `floor_area_m_2`, `glazed_area_m_2`, `volume_m_3`).
- Model Doctor: every check threshold is a named constant that is also passed to its
  message, so the text cannot disagree with the code; a message placeholder without a value
  now raises (a `check-failed` warning) instead of leaving a gap.
- Thermal Mass and Shade: `run` is split into `read_config` and `check_shade` (it was one
  line of about 1,500 characters); behaviour is unchanged.
- Every measure declares OpenStudio 3.10.0 as its minimum version, the oldest SDK CI tests
  (Performance Report and Summer Window said 3.11.0, three measures said nothing).

### Added
- Tests for each fix above, a Ruby test that runs the Performance Report on a fake
  EnergyPlus SQL file, and `tests/fixtures/report_summary.json`, which the Ruby and JS
  tests share so the registered values and the report summary must agree.
- `tests/support/measure_outputs.rb`: every successful measure run in the Ruby tests checks
  that each registered value is declared in `outputs` with the same type and listed in
  measure.xml. A test checks every Model Doctor `add()` call against its message placeholders.

## [0.7.1] - 2026-12-13

### Added
- Docs: a copy-paste prompt on the For coding agents page (English and Persian) that
  has an agent read the guide, install the measures, run Model Doctor on a copy of
  your model and compare a baseline with the measures.
- Error explainer: a rule for a damaged or truncated EPW weather file (`Unexpected error
  condition in middle of reading EPW file`), in English and Persian, in the app and in
  `explain.py`.
- Docs: Persian screenshots of the companion app's compare view and failed run; the run
  screenshots show the localised profile name and the new explainer card.
- A test that every in-page docs link points at a heading that exists.
- `tools/site/switch_domain.py`: moves the site origin to a custom domain in every
  tracked file with one command (dry run by default).

### Changed
- The website moved to https://greenhouselab.dev. Every link in the repo, the installer,
  the measures and the app points there; the old openstudio-greenhouse-lab.vercel.app
  address redirects permanently to the same page on the new domain.
- The website counts visits with Vercel Web Analytics, which sets no cookies; the
  privacy page says so in English and Persian.
- The website's security header now allows scripts only from the site itself, and the
  weather page's "Near me" button works after moving to it from another page.
- The home page loads the climate globe only when it scrolls into view (about 33 KB less
  JavaScript on first load), the climate chart no longer jumps on phones, and the author
  photo is smaller.

### Fixed
- Thermal Mass and Shade and Summer Window: automatic shade and the vent guard now use
  EMS names per zone. Running either measure on a second greenhouse no longer removes the
  first one's control (which had left its shade down all year). Older single-zone models
  keep working, and the Performance Report and Model Doctor read the new names.
- Thermal Mass and Shade rejects a shade whose transmittance plus reflectance is exactly 1,
  which EnergyPlus refuses, and re-runs no longer leave unused materials and schedules.
- The convexity check behind Preset and Geometry's automatic solar distribution caps very
  detailed zones (over 400 surfaces) instead of slowing to minutes.
- Companion app: Cancel and closing the window now stop EnergyPlus too, not only
  OpenStudio; a comparison can be cancelled; one failing scenario no longer stops the rest;
  the app shuts down after a running job when its window was closed; EPW files with a
  byte-order mark are accepted; an interrupted upload leaves no files behind.
- Companion app: hourly columns in an EnergyPlus CSV that also has timestep columns are
  weighted as hours, so flat-temperature periods are measured correctly.
- The older search on the CSV page links measure inputs to the measure page that
  documents them, and Persian results stay on Persian pages.
- Docs: Persian links to sections of the code signing, installation, quickstart and
  measure pages now land on the section (explicit heading ids), and the older report and
  CSV viewer pages link to sections that exist.

## [0.7.0] - 2026-12-12

### Added
- Docs: a Weather files page in English and Persian. Search 61 TMYx stations (every
  Iranian provincial capital, the climate explorer's 21 cities and neighbours) by
  city, province, country or coordinates, filter by region and ASHRAE climate zone,
  or sort by distance from you. Each card links to the official ZIP on
  climate.onebuilding.org (no copies are hosted) and explains EPW, DDY and STAT in
  OpenStudio. `tools/weather/build_index.py` builds and checks the index (#35).
- Docs: a "What is OpenStudio?" page in English and Persian: the parts, the modelling
  workflow, what you can study, how Greenhouse Lab plugs in, limits and a glossary,
  with official sources (#34).
- Downloads: a quickstart layout with the real installer output, three steps with
  install tabs and copy buttons, and every release file below it (#33).
- Home page built around the product: what you get, without and with Greenhouse Lab
  (Studio 01 numbers read from the data at build time), and an open-source section,
  in English and Persian (#20).
- New logo (a section of an attached sunspace with the sun), favicon, Apple icon and
  share image (#22), and a brand kit in `brand/` with logos, PNGs, wordmarks, a GitHub
  social preview and usage rules; the READMEs and the companion app use it (#24).
- Greenhouse Lab Model Doctor measure: a report-only check of weather, zone convexity,
  ground temperatures, glazing, air change rates, our measures and the EMS wiring, with
  English and Persian fixes in `doctor.json` and `report.html` (#21).
- Error explainer (`explain.py`, 40 rules as data) that reads `eplusout.err` and says
  what failed, why and what to do; and a read-only setup doctor
  (`openstudio.py doctor`) for installs, measure versions, the SketchUp plug-in and the
  "Loading Library Files" hang (#21).
- Template library: 11 greenhouse and sunspace models saved at OpenStudio 3.10, each
  with a preconfigured `workflow.osw`, bilingual READMEs, a preview and checked annual
  results; sourced tables of covers, crops, screens, infiltration and forms (#23).
- Greenhouse Geometry measure (lean-to, gable, Quonset, gothic and Venlo houses) and
  Greenhouse Preset measure (cover, crop setpoints, infiltration, night screen, solar
  distribution for your own geometry) (#23).
- Docs: a template gallery, a greenhouse modelling guide mapped to open Unmet Hours
  questions, and pages for Model Doctor and the error explainer, in English and
  Persian (#21, #23).
- Performance Report v2: a green design, a decisions summary with "what this means /
  what to try", A/B run comparison, monthly breakdown with degree-hours, export of any
  variable to CSV, and shade and vent figures for the automatic (EMS) controls (#25).
- Downloads page: Greenhouse Lab is the first section, with the install command, size
  and SHA-256 for each download, and release data in `web/data/releases.json` (#26).
- One-screen dashboard for the interactive Studio 01 model, with the results beside the
  model (#27).
- Climate explorer as a one-screen dashboard; all 21 cities re-run with the recommended
  automatic settings (#28).
- Companion app v2 (#29): a real window (Edge or Chrome app mode, `--browser` for a
  tab) with a sidebar, status bar, light and dark themes and English and Persian; a
  five-step guided study (model and weather, Model Doctor check, Recommended / Tutorial
  / Custom settings, run with live log and error explanation, Performance Report inside
  the app); Start from a template with hash-checked models; Settings and About with an
  update check; a Windows launcher with its own icon and version information.
- `greenhouse_lab-<version>-py3-none-any.whl` in the release build, so
  `uvx --from <wheel> openstudio-greenhouse-lab` runs the app without the exe (#29).
- Release workflow on GitHub: builds every asset from the repository source on a tag,
  signs the Windows launcher with SignPath once the project is approved, and leaves a
  draft release for a person to publish (#30).
- Code signing policy (`CODE_SIGNING_POLICY.md` and a docs page) (#30).
- Companion app docs rewritten for the new app, with screenshots, in English and
  Persian (#31).
- A measure-contract test that snapshots the argument keys of all six measures, so they
  cannot change unnoticed (#25).
- Linux CI for the Ruby measure tests on the supported OpenStudio SDKs (#23).

### Changed
- The three measures' inputs were polished, and the Performance Report measure is green
  itself; `build_site.py` no longer recolours it (#25).
- The installer counts measures dynamically and installs Geometry and Preset with the
  others (#23).
- The climate explorer shows the automatic settings; the per-city calendar seasons and
  the old shade penalty are gone (#28).
- Download links on the home page and footer point to the Greenhouse Lab section (#26).
- The Persian step 4 summary of the companion app names the settings profile in
  Persian («پیشنهادی (خودکار)», «آموزشی», «سفارشی») instead of the raw profile key.

### Fixed

- Model Doctor reports version 0.7.0 in `doctor.json`; the version test now covers it (#36).
- Companion app: a refused POST (no session) now reads a small body before answering, so on Windows the client gets the 403 instead of a connection reset. The connection-cap test no longer depends on machine speed.
- Ruby tests aborting on Linux: the OSRunner streams are restored after every run (#25).
- The doctor test loads Studio 01 saved at 3.10 on older SDKs, and CI runs every Ruby
  test file (#23).
- Regular expressions in the error explainer that could backtrack without limit (#21).
- Windows-only tests (UNC paths, PowerShell) are skipped on other systems, and the icon
  test compares pixels (#29).

### Security
- Companion app: a per-run session token (a one-time nonce URL sets an HttpOnly,
  SameSite=Strict cookie), Host and Origin checks, binding to 127.0.0.1 only, a
  Content-Security-Policy, a sandboxed report frame, upload limits and read-only user
  files (#29).
- UNC paths are refused, sockets have timeouts, and shutdown needs the token and is
  refused while a job runs (#29).
- The OpenStudio CLI is taken only from trusted install locations, which fixes a planted
  CLI being run from the working folder (#29).
- ReDoS fixes in the error explainer's rules and parser (#21).
- Release safety checks: every GitHub Action is pinned to a commit SHA, permissions are
  minimal, signing is conditional, the workflow only creates drafts, and the pinned
  CPython download is checked against its SHA-256 (#30).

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
