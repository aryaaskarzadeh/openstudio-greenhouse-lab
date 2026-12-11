# OpenStudio Toolkit

[راهنمای فارسی](README.fa.md) · [Validation](docs/VALIDATION.md) · [Security](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Explore EnergyPlus results on your computer. Inspect temperatures, compare sensible thermal loads and test passive sunspace upgrades with fixed thermostat schedules.

## Get started

Extract the Windows archive and open `OpenStudioToolkit.exe`. To start from source with Python 3.10 or later, run `python app.py` from this folder. Alternatively use `pip install .` and launch `openstudio-toolkit`. English is the default. Choose فارسی for right-to-left navigation. Offline reports include both languages.

1. Open an EnergyPlus SQL, a DView CSV or a CSV with units. Try [the synthetic sample](examples/synthetic_demo.csv) first.
2. Select air temperature, operative temperature and available thermostat setpoints. Filter by date and hour. Export an HTML report.
3. For simulation, install OpenStudio Application including EnergyPlus, or set `OPENSTUDIO_CLI` to its executable. Provide an OSM and EPW, confirm the two zones and pick mass, shade and temperature limits. Results go to `OpenStudio-Toolkit-Results` in your home folder.

## Interpret results

Ranking uses the sum of sensible heating and cooling in the selected room. Feasibility uses native timesteps. Charts summarize hourly data and may smooth peaks. Only tested feasible cases can win. Equivalent internal mass approximates water or solids without a tank mesh, stratification, circulation or evaporation. Review material assumptions and structural loading independently.

An OSM does not carry separate workflow measures. Optional cross-mixing is added at the EnergyPlus stage and is present in the generated IDF. Keep that IDF and configuration with the OSM. For a native ModelMeasure, see [the retrofit measure](measures/persian_sunspace_retrofit). The Python namespace remains `persian_sunspace` for compatibility.

## Development

Run `python -m unittest discover -s tests`, `node tests/test_web.js`, and, with the SDK installed, `openstudio tests/sdk_acceptance.rb`. Build the static site using `python build_site.py source.zip windows.zip site-dist` with the release archives. The site compares six previously simulated Rasht designs. Its interactive chart demo uses synthetic data. The local simulation service must stay on loopback.

License MIT. The localization layer adapts code from Dimah Starter and Dimah Portfolio. See the [credits and upstream revisions](THIRD_PARTY_NOTICES.md). OpenStudio and EnergyPlus are separate installations. This is an independent community project.
