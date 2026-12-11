# OpenStudio Greenhouse Lab

[راهنمای فارسی](README.fa.md) · [Validation](docs/VALIDATION.md) · [Security](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Compare shading and thermal storage in a standalone greenhouse or an attached sunspace. Bring your own OpenStudio model, weather file and temperature limits. Explore EnergyPlus results locally and export a shareable HTML report.

[Windows x64 download](https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/releases/latest/download/OpenStudio-Greenhouse-Lab-Windows-x64.zip) · [All downloads](https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/releases/latest) · [MIT license](LICENSE)

## Choose a model

| Project | Choose | How designs are ranked |
| --- | --- | --- |
| Standalone greenhouse | A greenhouse zone, no room | Greenhouse heating plus cooling, then degree-hours outside the selected band for ties |
| Attached sunspace | A greenhouse zone and a distinct room | Room heating plus cooling subject to both temperature limits |
| Existing results | SQL or CSV | Charts and summaries only |

Single-zone models select standalone mode automatically. In larger models choose either mode and review the zone names. One greenhouse zone is evaluated per run. Other zones stay in the model. The six Rasht examples are separate from your own simulations. A free-floating greenhouse can have zero HVAC load. Compare temperatures as well. Equal scores retain the first tested case.

For hourly EPW files under 16 MB with at least 95% temperature coverage per month, the app can suggest four consecutive warm months using monthly mean dry-bulb temperatures. This optional starting point can cross New Year. Check solar gain, crop needs and local conditions before applying it.

Use one weather run period and a self-contained OSM. A seasonal screen requires eligible exterior fixed glazing. The tool does not model plant growth, transpiration or crop yield. Set temperature limits for your own project.

## Get started

Extract the Windows archive and open `OpenStudioGreenhouseLab.exe`. To start from source with Python 3.10 or later, run `python app.py` from this folder. Alternatively use `pip install .` and launch `openstudio-greenhouse-lab`. English is the default. Choose فارسی for right-to-left navigation. Offline reports include both languages.

1. Open an EnergyPlus SQL, a DView CSV or a CSV with units. Try [the synthetic sample](examples/synthetic_demo.csv) first.
2. Select air temperature, operative temperature and available thermostat setpoints. Filter by date and hour. Export an HTML report.
3. For simulation, install OpenStudio Application including EnergyPlus, or set `OPENSTUDIO_CLI` to its executable. Provide an OSM and EPW, confirm the project type and zone selection and pick mass, shade and temperature limits. Results go to `OpenStudio-Greenhouse-Lab-Results` in your home folder.

## Interpret results

Ranking uses the sum of sensible heating and cooling in the selected target zone. Feasibility uses native timesteps. Charts summarize hourly data and may smooth peaks. Only tested feasible cases can win. Equivalent internal mass approximates water or solids without a tank mesh, stratification, circulation or evaporation. Review material assumptions and structural loading independently.

An OSM does not carry separate workflow measures. Optional cross-mixing is added at the EnergyPlus stage and is present in the generated IDF. Keep that IDF and configuration with the OSM. For a native ModelMeasure, see [the retrofit measure](measures/persian_sunspace_retrofit). The Python namespace remains `persian_sunspace` for compatibility.

## Development

Run `python -m unittest discover -s tests`, `node tests/test_web.js`, and, with the SDK installed, `openstudio tests/sdk_acceptance.rb`. Build the static site using `python build_site.py source.zip windows.zip site-dist` with the release archives. The site compares six previously simulated Rasht designs. Its interactive chart demo uses synthetic data. The local simulation service must stay on loopback.

License MIT. The localization layer adapts code from Dimah Starter and Dimah Portfolio. See the [credits and upstream revisions](THIRD_PARTY_NOTICES.md). OpenStudio and EnergyPlus are separate installations. This is an independent community project.
