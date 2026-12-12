# T01 · Attached sunspace on a studio (Studio 01)

The realistic Studio 01 teaching model: a glazed lean-to sunspace on the south of a heated studio in Rasht, with water barrels, a shaded glass roof and a summer vent. Start here to design a sunspace on a house.

![Preview](preview.svg)

| Item | Value |
| --- | --- |
| For | Architects, Researchers and students |
| Form | Lean-to sunspace on a studio |
| Size | 2.5 m × 8.0 m, gutter 2.4 m, ridge 3.0 m |
| Climate | Rasht, Iran |
| Measures | Thermal Mass and Shade, Summer Window, Performance Report |

The sunspace is free-running; the studio is heated and cooled (20–28 °C). Same model as the tutorial, so its lessons and the world comparison apply.

## Key results

Annual run with Rasht, Iran TMYx weather, OpenStudio 3.11.0 (EnergyPlus 25.2.0).

| Result | Value |
| --- | --- |
| Peak greenhouse air temperature | 58.7 °C |
| Lowest greenhouse air temperature | 0.2 °C |
| Hours above 35 °C | 735 h |
| Hours below 5 °C | 10 h |
| Heating per floor area | 0.0 kWh/m² |
| Heating, whole greenhouse | 0 kWh |
| Infiltration, mean | 1.54 ACH |
| Window ventilation, mean | 2.67 ACH |
| Window ventilation, median open hour | 15.3 ACH |
| Window ventilation, 95th percentile open hour | 39.4 ACH |
| Window ventilation, hourly peak (storm wind) | 61.9 ACH |

## Modelling choices

- Identical to site/Studio-01.osm (infiltration 0.5 ACH studio and 1.5 ACH sunspace, 100 mm concrete topping, 16 °C ground, glazed lean-to roof, north window), saved at OpenStudio 3.10.
- Workflow inputs are the Studio 01 example of the measure reference (site/studio-settings.json).
- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.

## Open and run

1. Download the weather file [IRN_GI_Rasht.Intl.AP.407190_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_2_Asia/IRN_Iran/GI_Gilan/IRN_GI_Rasht.Intl.AP.407190_TMYx.2011-2025.zip) (ZIP from climate.onebuilding.org) and unzip it.
2. In OpenStudio Application 1.10 or later, open `T01_attached_sunspace.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.
3. Run. The Performance Report opens under Results.

Or from the command line, with the EPW copied to `T01_attached_sunspace/files/`:

```sh
openstudio run -w T01_attached_sunspace/workflow.osw
```

## Sources

- [Greenhouse Lab Studio 01 teaching model (this repository)](https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/blob/main/site/Studio-01.osm)
- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.

Made with [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/docs/templates), MIT licence.
