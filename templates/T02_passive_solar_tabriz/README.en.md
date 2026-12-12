# T02 · Passive solar greenhouse with an insulated north wall

An east–west lean-to of double PE film whose insulated brick north wall stores the sun, after the Chinese solar greenhouse and the NW Iran study of Mobtaker et al. Winter leafy greens in Tabriz, with backup heating only below 7–10 °C.

![Preview](preview.svg)

| Item | Value |
| --- | --- |
| For | Commercial growers, Researchers and students |
| Form | Lean-to |
| Size | 9.0 m × 60.0 m, gutter 0.0 m, ridge 4.5 m |
| Cover | Double inflated PE film |
| Crop | Cool-season leafy greens (spinach, chard) (heating 10.0 °C by day, 7.2 °C at night) |
| Air leakage | New double plastic film (1.12 ACH) |
| Vent | 81.0 m² clear opening per zone (15 % of its floor; EP406 asks for 15–20 % per vent row) |
| Climate | Tabriz, Iran |
| Measures | Greenhouse Preset, Summer Window, Performance Report |
| Floor | Soil on Kiva ground |
| Heating | Ideal heating, no cooling; the vents cool |

A lean-to approximation of a Chinese-style solar greenhouse. Use it to test north-wall insulation and night screens against heating energy.

## Key results

Annual run with Tabriz, Iran TMYx weather, OpenStudio 3.11.0 (EnergyPlus 25.2.0).

| Result | Value |
| --- | --- |
| Peak greenhouse air temperature | 41.9 °C |
| Lowest greenhouse air temperature | 7.2 °C |
| Hours above 35 °C | 375 h |
| Hours below 5 °C | 0 h |
| Heating per floor area | 61.1 kWh/m² |
| Heating, whole greenhouse | 33,006 kWh |
| Infiltration, mean | 1.15 ACH |
| Window ventilation, mean | 40.6 ACH |
| Window ventilation, median open hour | 50.5 ACH |
| Window ventilation, 95th percentile open hour | 185.7 ACH |
| Window ventilation, hourly peak (storm wind) | 419.9 ACH |

EnergyPlus rates the cover at U 3.13 W/m²K, SHGC 0.78 and light transmittance 0.77.

## Modelling choices

- Span 9.0 m, length 60 m and ridge 4.5 m are the Liao-Shen model (PLOS ONE 2020). Its 1.6 m rear roof is not modelled: the lean-to rises straight from the ground at the front to the top of the north wall.
- The north wall is the 100 mm brick + 50 mm board assembly of materials.json, much thinner than the >0.76 m walls Purdue describes.
- Vent: the roof window; stack height half the rise of the vent (one opening).
- The vent opens above the higher of the crop venting temperature and the day heating setpoint + 4 °C, the lower end of the 4-6 °C that ASAE EP406 asks for the first ventilation stage, so venting never fights the heating.
- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.

## Open and run

1. Download the weather file [IRN_EA_Tabriz.Intl.AP.407060_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_2_Asia/IRN_Iran/EA_East_Azarbaijan/IRN_EA_Tabriz.Intl.AP.407060_TMYx.2011-2025.zip) (ZIP from climate.onebuilding.org) and unzip it.
2. In OpenStudio Application 1.10 or later, open `T02_passive_solar_tabriz.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.
3. Run. The Performance Report opens under Results.

Or from the command line, with the EPW copied to `T02_passive_solar_tabriz/files/`:

```sh
openstudio run -w T02_passive_solar_tabriz/workflow.osw
```

## Sources

- [PLOS ONE (2020) Liao-Shen solar greenhouse model](https://journals.plos.org/plosone/doi?id=10.1371/journal.pone.0242002)
- [Purdue PPDL: Chinese-style greenhouse](https://ag.purdue.edu/department/btny/ppdl/potw-dept-folder/2022/chinese-style-greenhouse.html)
- [Mobtaker et al. (2019) passive solar greenhouse, NW Iran](https://econpapers.repec.org/RePEc:eee:renene:v:135:y:2019:i:c:p:88-97)
- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.

Made with [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/docs/templates), MIT licence.
