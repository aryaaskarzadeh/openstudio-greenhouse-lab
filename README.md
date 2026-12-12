<p align="center">
  <img src="brand/logo-lg.svg" width="96" height="96" alt="Greenhouse Lab logo">
</p>

<h1 align="center">Greenhouse Lab for OpenStudio</h1>

<p align="center">Keep your plants in range, all year. Free, open-source greenhouse tools for OpenStudio.</p>

[Live site](https://openstudio-greenhouse-lab.vercel.app/) · [Interactive design review](https://openstudio-greenhouse-lab.vercel.app/review.html)

### Install in OpenStudio Application

With [uv](https://docs.astral.sh/uv/), run one command from your terminal.

```sh
uv run https://openstudio-greenhouse-lab.vercel.app/install.py
```

Or [download install.py](https://openstudio-greenhouse-lab.vercel.app/install.py) with its [SHA-256](https://openstudio-greenhouse-lab.vercel.app/install.py.sha256) and run `python -I install.py` with Python 3.10+. The script contains the 17 measure files and needs no network after download. It never runs Ruby, edits a model, or installs OpenStudio. Reopen OpenStudio after the **6/6** message. Search **My Measures** for **Greenhouse Lab**.

No OpenStudio yet? This downloads OpenStudio Application, the SDK or the SketchUp Plug-in in the version you choose from the official releases, checks GitHub's SHA-256 and opens the installer ([all versions](https://openstudio-greenhouse-lab.vercel.app/docs/downloads)):

```sh
uv run https://openstudio-greenhouse-lab.vercel.app/openstudio.py
```

For a persistent command, run these in a Python environment with pip. The source comes from GitHub.

```sh
python -m pip install --upgrade https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/archive/refs/heads/main.zip
greenhouse-lab install
greenhouse-lab check
```

The desktop app is required. Set `--app` or `OPENSTUDIO_APP` to an executable for nonstandard installations. The installer reads the Coalition BCLMeasure preference and otherwise uses `~/OpenStudio/Measures`. Override with `--measures-dir` or `OPENSTUDIO_MEASURES_DIR` (absolute directory). Check **Preferences → Change My Measures Directory** if your application uses a different path. Run as the current user. Avoid administrator or root sessions.

Use `--dry-run` to preview. The check command exits 0 for current, 3 for missing or recognized older measures, and 1 for detection, integrity or file errors. Reruns skip identical files. Upgrades of the three original releases are backed up in a new directory under `Greenhouse-Lab-Backups` beside My Measures. Use `--backup-dir` for another location on the same drive. Review local edits before using `--update` for changed copies with matching UIDs. Unknown IDs, unexpected files and linked destinations are rejected. To restore, close the app, move the corresponding new folders out of My Measures and put the saved folders back. Keep the teaching model and EPW outside the library.

### Why this kit exists

A hot zone does not tell you whether ventilation was available or the window was already open. Performance Report aligns hourly temperature, airflow, schedules and loads. It points to the relevant control and a test to run, without claiming that correlation proves the cause.

[Agent quick guide](https://openstudio-greenhouse-lab.vercel.app/llms.txt) · [Full guide](https://openstudio-greenhouse-lab.vercel.app/llms-full.txt) · [Input reference](https://openstudio-greenhouse-lab.vercel.app/measures.json)

The measures ZIP includes a purpose-built, weather-free Studio-01.osm for SDK 3.11, START.txt and the input reference. Copy only the three measure folders into My Measures. Use your own EPW. The new daily windows accept overnight ranges. Positive clear area overrides the fraction. Set a separate room band and report language in Performance Report. The sample is a simplified two-zone study. The opening, barrel and shade illustration is conceptual.

### Start with the OpenStudio measures

[Six-step illustrated guide](https://openstudio-greenhouse-lab.vercel.app/docs/quickstart) · [Documentation](https://openstudio-greenhouse-lab.vercel.app/docs) · [Download all six measures](https://openstudio-greenhouse-lab.vercel.app/Greenhouse-Lab-OpenStudio-Measures.zip)

Run Performance Report on a baseline first. Test Thermal Mass and Shade and Summer Window on a copy. Compare hot and cold degree-hours, peak temperature and sensible loads at the same limits and weather. Select an episode to see the hourly evidence and the next setting to test. The guidance is rule-based and cannot establish causation.

### Optional CSV review in the browser

Open the HTML report in a browser and click **Export hourly CSV** for all zones in the selected weather period. Drop the exported file or one UTF-8, comma-delimited EnergyPlus CSV into the [local viewer](https://openstudio-greenhouse-lab.vercel.app/csv.html). Include Date/Time or timestamp and Zone Mean Air Temperature [C] or [F]. Use one continuous hourly weather run with interval-end timestamps. Limits are 12 MB, 8,784 rows, 100 zones and 200 recognized series. The browser converts °F to °C and supported sensible energy columns to kWh. Other frequencies and unsupported columns are excluded. Exported HTML includes the parsed series and zone names. Treat it as project data when sharing. For equipment and schedules, use the native measure.

[راهنمای فارسی](README.fa.md) · [Validation](docs/VALIDATION.md) · [Security](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Compare shading and thermal storage in a standalone greenhouse or an attached sunspace. Bring your own OpenStudio model, weather file and temperature limits. Explore EnergyPlus results locally and export a shareable HTML report.

[Windows x64 download](https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/releases/latest/download/OpenStudio-Greenhouse-Lab-Windows-x64.zip) · [All downloads](https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/releases/latest) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

## Start inside OpenStudio

[Get current measures in the source ZIP](https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/archive/refs/heads/main.zip) · [OpenStudio workflow guide](https://openstudiocoalition.org/getting_started/creating_your_model/)

Extract the **three subfolders inside measures/** into your **My Measures** directory. Keep each `measure.xml` next to `measure.rb` and preserve the resources folder. Check the directory in OpenStudio Preferences and reopen the model. In the **Measures** tab, add only the steps you need.

| During design | Measure | What you control |
| --- | --- | --- |
| Test storage or solar protection | Greenhouse Lab - Thermal Mass and Shade | Pick a zone from the model. Set water, concrete, brick or stone, equivalent dimensions, season and optical properties. Leave existing shades alone unless you intentionally replace them. Optionally turn on winter air exchange with the adjoining zone (off by default). |
| Model a summer opening | Greenhouse Lab - Summer Window | Pick a real exterior operable window, effective opening fraction, indoor threshold, indoor–outdoor difference, stack height, wind cutoff and dates. Skip this step if ventilation is already modeled. |
| Review a simulation | Greenhouse Lab - Performance Report | Add under Reporting Measures and run the model. Select a period, zone, month and temperature band in the report. Print or switch languages without rerunning. |

### Architect's review

Run **Greenhouse Lab - Performance Report** with a weather file on any named thermal zones. Open **Compare zones** to rank hours above and below your selected limits. Set a separate range for each zone, choose a month, and click a peak or a point on the chart. The report remembers ranges per weather period and zone until you reload it. The initial 5–35 °C band is an example. Set project-specific limits before interpreting the counts.

Check the readings and settings shown for the selected hour. Ventilation totals cannot distinguish multiple openings. Missing readings stay unavailable. The report suggests checks and controlled reruns, never edits the model or proves causality. No model upload or external API is required. Run **python build_site.py** to generate the static site, synthetic example and native ZIP in **site-dist/**.

For a first pass, add just the report. It requests hourly variables and leaves geometry and HVAC alone. The report shows hourly means, so use timestep output for strict limits. The window measure does not cut new openings, replace AirflowNetwork or add winter heat transfer. It models one equivalent opening in a zone. Confirm the effective area and dates. A window area is not a guaranteed ventilation rate.

The model measures can also be applied to a copy via **Components & Measures → Apply Measure Now**. Avoid applying the same intervention both permanently and as a workflow step. An OSM alone does not carry its workflow. When sharing an OpenStudio project, keep the same-named project folder, measures, weather file and OSW together. Check file references on the receiving machine.

The three measures were tested with OpenStudio SDK 3.11.0 and EnergyPlus 25.2. The optional local companion below handles batch comparisons. You do not need Python, a separate app or an account to use the native measures.

## Start from a template

`templates/` holds eleven ready models: a sunspace on a studio, a home conservatory, high tunnels, gothic and gable houses, gutter-connected and Venlo glasshouses, a passive solar greenhouse and a traditional Iranian house. Each is saved at OpenStudio 3.10, with a `workflow.osw` whose measures are already set and its annual results. Covers, crop setpoints, screens and air leakage come from sourced tables in `templates/data/`. The [template library](https://openstudio-greenhouse-lab.vercel.app/docs/templates) has one ZIP per template, and the [modelling guide](https://openstudio-greenhouse-lab.vercel.app/docs/modelling-guide) explains the choices. Two measures build the same models for your own project: **Greenhouse Geometry** draws lean-to, gable, Quonset, gothic and Venlo houses from their dimensions, and **Greenhouse Preset** applies a cover, crop, air leakage class and night screen to your own geometry. `python templates/tools/build_templates.py build|run` regenerates and simulates the library.

## Choose a model

| Project | Choose | How designs are ranked |
| --- | --- | --- |
| Standalone greenhouse | A greenhouse zone, no room | Greenhouse heating plus cooling, then degree-hours outside the selected band for ties |
| Attached sunspace | A greenhouse zone and a distinct room | Room heating plus cooling subject to both temperature limits |
| Existing results | SQL or CSV | Charts and summaries only |

Single-zone models select standalone mode automatically. In larger models choose either mode and review the zone names. One greenhouse zone is evaluated per run. Other zones stay in the model. The six Rasht examples are separate from your own simulations. A free-floating greenhouse can have zero HVAC load. Compare temperatures as well. Equal scores retain the first tested case.

For hourly EPW files under 16 MB with at least 95% temperature coverage per month, the app can suggest four consecutive warm months using monthly mean dry-bulb temperatures. This optional starting point can cross New Year. Check solar gain, crop needs and local conditions before applying it.

Use one weather run period and a self-contained OSM. A seasonal screen requires eligible exterior fixed glazing. The tool does not model plant growth, transpiration or crop yield. Set temperature limits for your own project.

## Optional companion app

The companion is a real desktop app, not a browser tab. It opens in its own window (Microsoft Edge in app mode, or Chrome; the default browser if neither is installed; `--browser` forces the normal browser), with a sidebar, a status bar that shows the OpenStudio version it found, light and dark themes, and English or فارسی (right to left). Everything stays on this computer.

Ways to start it:

- **Windows ZIP:** extract it under your own user profile (for example your Documents or `%LOCALAPPDATA%` folder), not into a folder anyone can write to such as `C:\SomeFolder`, and open `OpenStudioGreenhouseLab.exe`. The launcher starts the bundled Python, waits for the app, opens the window and stops the app when you close it. A second start only opens another window. The exe is not code-signed, so Windows SmartScreen can warn about an unrecognised app: choose More info, then Run anyway, or use the next option.
- **No exe, no SmartScreen** (needs [uv](https://docs.astral.sh/uv/)): `uvx --from https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/releases/latest/download/greenhouse_lab-0.6.0-py3-none-any.whl openstudio-greenhouse-lab`. The wheel file name must be exact, because uv accepts only the standard `name-version-py3-none-any.whl` form; after a new release, change the version in the name (the release build prints the command). `pip install greenhouse_lab-0.6.0-py3-none-any.whl` then `openstudio-greenhouse-lab` works too. Check the wheel against `Greenhouse-Lab-SHA256.txt` on the release page before you run it (`certutil -hashfile <wheel> SHA256`).
- **From source** (Python 3.10 or later): `python app.py` in this folder, or `pip install .` and `openstudio-greenhouse-lab`.

Home offers Open results, New study and, Start from a template (copies the template's model and workflow into a new project in the results folder and continues at the check step; you choose a weather file), and lists your recent projects (paths and names only, in `%LOCALAPPDATA%\GreenhouseLab\recent.json`, or `~/.greenhouse-lab/recent.json`). The five-step study guide takes a model and weather file through the Model Doctor, the settings (Recommended automatic, Tutorial or Custom, the four parts, temperature limits), the run with a live log and, if EnergyPlus fails, a plain-language explanation of its error file, and the Performance Report inside the app. Settings holds the OpenStudio path (detected by the setup doctor, or set by hand), the results folder, language, theme and per-user Start menu and desktop shortcuts. About has a Check for updates button, the only time the app contacts the internet.

1. Open an EnergyPlus SQL, a DView CSV or a CSV with units. Try [the synthetic sample](examples/synthetic_demo.csv) first.
2. Select air temperature, operative temperature and available thermostat setpoints. Filter by date and hour. Export an HTML report.
3. For simulation, install OpenStudio Application including EnergyPlus, or set `OPENSTUDIO_CLI` to its executable. Provide an OSM and EPW, confirm the project type and zone selection and pick mass, shade and temperature limits. Results go to `OpenStudio-Greenhouse-Lab-Results` in your home folder.

## Interpret results

Ranking uses the sum of sensible heating and cooling in the selected target zone. Feasibility uses native timesteps. Charts summarize hourly data and may smooth peaks. Only tested feasible cases can win. Equivalent internal mass approximates water or solids without a tank mesh, stratification, circulation or evaporation. Review material assumptions and structural loading independently.

An OSM does not carry separate workflow measures. Optional cross-mixing is added at the EnergyPlus stage and is present in the generated IDF. Keep that IDF and configuration with the OSM. For a native ModelMeasure, see [the retrofit measure](measures/persian_sunspace_retrofit). The Python namespace remains `persian_sunspace` for compatibility.

## Development

### Website

The site and documentation live in `web/`: a Next.js app with Fumadocs MDX, Tailwind CSS and shadcn/ui on Base UI, built on the same stack and structure as the [dimah-s3 docs](https://s3.dimah.dev). It is a static export in English (`/`) and Persian (`/fa`). Each docs page is `web/content/docs/<page>.mdx` with its translation next to it as `<page>.fa.mdx`. `python build_site.py` still generates the installer, the native ZIP, the offline reports and the agent files; the web build copies them beside its pages.

```sh
python build_site.py
cd web
pnpm install
pnpm dev      # http://localhost:3000
pnpm build    # static export in web/out
```

### Tests

Run `python -m unittest discover -s tests`, `node tests/test_web.js`, and, with the SDK installed, `openstudio tests/sdk_acceptance.rb`, `openstudio tests/native_measures.rb` and `openstudio tests/doctor_measure.rb`. Build every release asset with `python tools/releases/build_release.py --out DIR --python-embed python-3.13.17-embed-amd64.zip`; the Windows bundle needs the .NET Framework `csc.exe`. The site compares six previously simulated Rasht designs. Its interactive chart demo uses synthetic data. The local simulation service must stay on loopback.

License MIT. The localization layer adapts code from Dimah Starter and Dimah Portfolio. See the [credits and upstream revisions](THIRD_PARTY_NOTICES.md). OpenStudio and EnergyPlus are separate installations. This is an independent community project.

## Layout checks behind the site

Six EnergyPlus 25.2 weather runs used Rasht TMY2, 8,760 hours each. The 3 m tall test spaces used a 65% exterior wall glazing ratio in the free-running greenhouse and 20% in any adjacent rooms with ideal loads at 21/27 °C. All dimensions below are in metres. The intervention combined two equivalent 200 L water units, seasonal shade on fixed exterior windows and a south operable window at 25% free area, 26 °C threshold and 1 °C minimum indoor-outdoor difference. Other measure inputs used their defaults.

| Geometry | Hours above 35 °C, baseline | With controls | Peak with controls |
|---|---:|---:|---:|
| Detached 6 × 4 | 3475 | 105 | 39.9 °C |
| South strip 8 × 2.5 against an 8 × 5 room | 3763 | 494 | 42.1 °C |
| Corner 5 × 3 with rooms north and east | 3205 | 291 | 39.6 °C |

These are integration checks on newly drawn plans. Ground temperatures used the 18 °C fallback. The annual runs had warnings about absent design days, unused objects, meters and missing optional series, with zero severe errors. No winter mixing was installed in these cases. No case eliminated all hot hours. Change one input per run to isolate individual effects.


## Studio 01 lesson validation

OpenStudio 1.12 (SDK 3.11), EnergyPlus 25.2, Rasht TMYx 2011–2025 (Rasht.Intl.AP, WMO 407190), 8,760 hours per run. See site/studio-settings.json. Studio 01 includes infiltration (0.5 ACH in the Studio, 1.5 ACH in the Sunspace), a 100 mm concrete floor topping and a constant 16 °C ground-temperature placeholder. Unconditioned Sunspace with a glazed, south-sloping lean-to roof, ideal loads in Studio. The site uses the March 17–19 excerpt from the fourth run. The fifth run changes only the ventilation start date from June 1 to March 1.

| Case | Sunspace >35 °C (h) | Peak °C | Room heating kWh | Room cooling kWh |
|---|---:|---:|---:|---:|
| Report only | 2998 | 66.96 | 2039.44 | 1545.35 |
| Two 200 L equivalent water units | 3044 | 65.84 | 2018.38 | 1529.47 |
| Add scheduled shade | 1473 | 58.67 | 2241.45 | 663.95 |
| Add summer vent | 735 | 58.67 | 2242.35 | 537.41 |
| Start ventilation in March | 531 | 56.87 | 2299.96 | 515.85 |

The sample's hottest hour, March 18 at 14:00, is also the fourth case's annual maximum; it dropped from 58.67 °C to 35.15 °C in the fifth case. The fifth case's annual maximum, 56.87 °C on February 7, falls before either ventilation season. Two water units lower the peak but give more hours above 35 °C than the report-only run, because the mass holds warmth into the evening. These simplified simulations do not establish an optimum. There were warnings about meters, unused fuels and unavailable optional output series. No severe errors occurred.
