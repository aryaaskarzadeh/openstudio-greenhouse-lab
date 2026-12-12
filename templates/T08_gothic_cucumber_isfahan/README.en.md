# T08 · Iranian gothic multispan, cucumber

Three 9.6 m gothic spans with a 6 m ridge under single PE, about 3,000 m², heated for cucumber in Isfahan: the modern Iranian PE greenhouse.

![Preview](preview.svg)

| Item | Value |
| --- | --- |
| For | Commercial growers |
| Form | Gothic arch |
| Size | 3 spans of 9.6 m × 104 m, gutter 4.0 m, ridge 6.0 m |
| Cover | Single PE film 0.15 mm |
| Crop | Cucumber (heating 23.9 °C by day, 15.6 °C at night) |
| Air leakage | New double plastic film (1.12 ACH) |
| Vent | 122 m² clear opening per zone (12 % of its floor; EP406 asks for 15–20 % per vent row) |
| Climate | Isfahan, Iran |
| Measures | Greenhouse Preset, Summer Window, Performance Report |
| Floor | Soil on Kiva ground |
| Heating | Ideal heating, no cooling; the vents cool |

## Key results

Annual run with Isfahan, Iran TMYx weather, OpenStudio 3.11.0 (EnergyPlus 25.2.0).

| Result | Value |
| --- | --- |
| Peak greenhouse air temperature | 49.1 °C |
| Lowest greenhouse air temperature | 15.6 °C |
| Hours above 35 °C | 1,248 h |
| Hours below 5 °C | 0 h |
| Heating per floor area | 143.2 kWh/m² |
| Heating, whole greenhouse | 429,046 kWh |
| Infiltration, mean | 1.16 ACH |
| Window ventilation, mean | 7.75 ACH |
| Window ventilation, median open hour | 9.9 ACH |
| Window ventilation, 95th percentile open hour | 54.6 ACH |
| Window ventilation, hourly peak (storm wind) | 133.5 ACH |

EnergyPlus rates the cover at U 6.35 W/m²K, SHGC 0.87 and light transmittance 0.87.

## Modelling choices

- Ridge 6.0 m: Rezaei 2026; span 9.6 m and gutter 4.0 m: the upper ends for arch PE multispans in von Elsner et al.; length 104 m gives about 3,000 m², the smallest area in Rezaei Table 2.
- Fan-and-pad cooling is not modelled; roof vents stand in for it.
- Infiltration: EP406 has no single-film class; the new double film class is used.
- The vent opens above the higher of the crop venting temperature and the day heating setpoint + 4 °C, the lower end of the 4-6 °C that ASAE EP406 asks for the first ventilation stage, so venting never fights the heating.
- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.

## Open and run

1. Download the weather file [IRN_ES_Isfahan-Shahid.Beheshti.Intl.AP.408000_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_2_Asia/IRN_Iran/ES_Esfahan/IRN_ES_Isfahan-Shahid.Beheshti.Intl.AP.408000_TMYx.2011-2025.zip) (ZIP from climate.onebuilding.org) and unzip it.
2. In OpenStudio Application 1.10 or later, open `T08_gothic_cucumber_isfahan.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.
3. Run. The Performance Report opens under Results.

Or from the command line, with the EPW copied to `T08_gothic_cucumber_isfahan/files/`:

```sh
openstudio run -w T08_gothic_cucumber_isfahan/workflow.osw
```

## Sources

- [Rezaei (2026) Greenhouse types in Iran](https://gppj.araku.ac.ir/article_738240_8e2f5e3f5beeb897935aece656ea0990.pdf)
- [von Elsner et al. (2000) Review of structural and functional characteristics of greenhouses in European Union countries, part II](https://www.ceac.arizona.edu/sites/default/files/REVIEW%20PART%202.pdf)
- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.

Made with [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/docs/templates), MIT licence.
