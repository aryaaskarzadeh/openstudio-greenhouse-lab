# OpenStudio Greenhouse Lab

[Live site](https://openstudio-greenhouse-lab.vercel.app/) · [Interactive design review](https://openstudio-greenhouse-lab.vercel.app/review.html)

### Quick CSV review in the browser

Drop one UTF-8, comma-delimited EnergyPlus CSV on the home page. Include Date/Time or timestamp and Zone Mean Air Temperature [C] or [F]. Use one continuous hourly weather run with interval-end timestamps. Limits are 12 MB, 8,784 rows, 100 zones and 200 recognized series. The browser converts °F to °C and supported sensible energy columns to kWh. Other frequencies and unsupported columns are excluded. Exported HTML includes the parsed series and zone names. Treat it as project data when sharing. For equipment and schedules, use the native measure.

[راهنمای فارسی](README.fa.md) · [Validation](docs/VALIDATION.md) · [Security](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Compare shading and thermal storage in a standalone greenhouse or an attached sunspace. Bring your own OpenStudio model, weather file and temperature limits. Explore EnergyPlus results locally and export a shareable HTML report.

[Windows x64 download](https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/releases/latest/download/OpenStudio-Greenhouse-Lab-Windows-x64.zip) · [All downloads](https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/releases/latest) · [MIT license](LICENSE)

## Start inside OpenStudio

[Get current measures in the source ZIP](https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/archive/refs/heads/main.zip) · [OpenStudio workflow guide](https://openstudiocoalition.org/getting_started/creating_your_model/)

Extract the **three subfolders inside measures/** into your **My Measures** directory. Keep each `measure.xml` next to `measure.rb` and preserve the resources folder. Check the directory in OpenStudio Preferences and reopen the model. In the **Measures** tab, add only the steps you need.

| During design | Measure | What you control |
| --- | --- | --- |
| Test storage or solar protection | Greenhouse Lab - Thermal Mass and Shade | Pick a zone from the model. Set water, concrete, brick or stone, equivalent dimensions, season and optical properties. Leave existing shades alone unless you intentionally replace them. |
| Model a summer opening | Greenhouse Lab - Summer Window | Pick a real exterior operable window, effective opening fraction, indoor threshold, indoor–outdoor difference, stack height, wind cutoff and dates. Skip this step if ventilation is already modeled. |
| Review a simulation | Greenhouse Lab - Performance Report | Add under Reporting Measures and run the model. Select a period, zone, month and temperature band in the report. Print or switch languages without rerunning. |

### Architect's review

Run **Greenhouse Lab - Performance Report** with a weather file on any named thermal zones. Open **Compare zones** to rank hours above and below your selected limits. Set a separate range for each zone, choose a month, and click a peak or a point on the chart. The report remembers ranges per weather period and zone until you reload it. The initial 5–35 °C band is an example. Set project-specific limits before interpreting the counts.

Check the readings and settings shown for the selected hour. Ventilation totals cannot distinguish multiple openings. Missing readings stay unavailable. The report suggests checks and controlled reruns, never edits the model or proves causality. No model upload or external API is required. Run **python build_site.py** to generate the static site, synthetic example and native ZIP in **site-dist/**.

For a first pass, add just the report. It requests hourly variables and leaves geometry and HVAC alone. The report shows hourly means, so use timestep output for strict limits. The window measure does not cut new openings, replace AirflowNetwork or add winter heat transfer. It models one equivalent opening in a zone. Confirm the effective area and dates. A window area is not a guaranteed ventilation rate.

The model measures can also be applied to a copy via **Components & Measures → Apply Measure Now**. Avoid applying the same intervention both permanently and as a workflow step. An OSM alone does not carry its workflow. When sharing an OpenStudio project, keep the same-named project folder, measures, weather file and OSW together. Check file references on the receiving machine.

The three measures were tested with OpenStudio SDK 3.11.0 and EnergyPlus 25.2. The optional local companion below handles batch comparisons. You do not need Python, a separate app or an account to use the native measures.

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

Extract the Windows archive and open `OpenStudioGreenhouseLab.exe`. To start from source with Python 3.10 or later, run `python app.py` from this folder. Alternatively use `pip install .` and launch `openstudio-greenhouse-lab`. English is the default. Choose فارسی for right-to-left navigation. Offline reports include both languages.

1. Open an EnergyPlus SQL, a DView CSV or a CSV with units. Try [the synthetic sample](examples/synthetic_demo.csv) first.
2. Select air temperature, operative temperature and available thermostat setpoints. Filter by date and hour. Export an HTML report.
3. For simulation, install OpenStudio Application including EnergyPlus, or set `OPENSTUDIO_CLI` to its executable. Provide an OSM and EPW, confirm the project type and zone selection and pick mass, shade and temperature limits. Results go to `OpenStudio-Greenhouse-Lab-Results` in your home folder.

## Interpret results

Ranking uses the sum of sensible heating and cooling in the selected target zone. Feasibility uses native timesteps. Charts summarize hourly data and may smooth peaks. Only tested feasible cases can win. Equivalent internal mass approximates water or solids without a tank mesh, stratification, circulation or evaporation. Review material assumptions and structural loading independently.

An OSM does not carry separate workflow measures. Optional cross-mixing is added at the EnergyPlus stage and is present in the generated IDF. Keep that IDF and configuration with the OSM. For a native ModelMeasure, see [the retrofit measure](measures/persian_sunspace_retrofit). The Python namespace remains `persian_sunspace` for compatibility.

## Development

Run `python -m unittest discover -s tests`, `node tests/test_web.js`, and, with the SDK installed, `openstudio tests/sdk_acceptance.rb` and `openstudio tests/native_measures.rb`. Build the static site using `python build_site.py source.zip windows.zip site-dist` with the release archives. The site compares six previously simulated Rasht designs. Its interactive chart demo uses synthetic data. The local simulation service must stay on loopback.

License MIT. The localization layer adapts code from Dimah Starter and Dimah Portfolio. See the [credits and upstream revisions](THIRD_PARTY_NOTICES.md). OpenStudio and EnergyPlus are separate installations. This is an independent community project.
