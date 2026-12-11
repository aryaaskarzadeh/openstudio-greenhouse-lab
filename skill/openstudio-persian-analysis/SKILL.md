---
name: openstudio-persian-analysis
description: Analyze OpenStudio/EnergyPlus SQL or CSV outputs in Persian, diagnose temperature plateaus using HVAC evidence, and compare sunspace water-mass and seasonal-shade scenarios with explicit comfort constraints.
---

Use the bundled `scripts/analyze.py` for output analysis or scenario evaluation. It requires Python 3.10+; model execution additionally requires OpenStudio Application with its matching EnergyPlus. Read [modeling.md](references/modeling.md) before changing thermal mass, shading, or transfer controls.

For SQL/CSV, discover zone names, units, reporting frequencies and calendar from the file. Do not assume a 365-day year or a zone named `home`. Preserve missing samples as gaps. Convert F/K to C and interval energy to kWh; conserve energy when aggregating. Prefer native timestep data, exclude warmup/design periods from annual conclusions, and do not count duplicate hourly/timestep series twice.

Run `python scripts/analyze.py analyze input.sql --output analysis.json`. Explain plateaus using thermostat and heating/cooling evidence; a flat room temperature alone does not establish a broken chart or an efficient building. Distinguish ideal-load thermal demand from equipment electricity, fan power and cost.

For a model, inspect available zones with `python scripts/analyze.py inspect model.osm --output zones.json`. Choose one greenhouse zone per run. Use `project_type` set to `standalone` without `room_zone` or `airflow` for independent greenhouses. For `attached`, choose a different room zone. Ask when ambiguous. Obtain the EPW and explicit temperature limits, allowed violation hours, mass inventory and summer dates. Keep thermostat settings, geometry, schedules outside the requested scope and the original source unchanged. Run a baseline plus a bounded scenario set using `python scripts/analyze.py run model.osm weather.epw config.json --output results-folder`.

Select the minimum target heating and cooling demand (room for attached projects, greenhouse for standalone projects, breaking standalone ties by degree-hours outside the temperature band) only among successful cases that meet all stated constraints at native timestep resolution. If none qualify, say so. Report the cases tested, failures, weather/source hashes, temperature violations, modeling assumptions and the remaining uncertainties. Never call this a global or economic optimum.

Publishing or uploading results is a separate action requiring user instructions; model files are not automatically licensed for public redistribution with this code.
