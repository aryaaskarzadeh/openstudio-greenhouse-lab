# T05 · Gutter-connected tomato house, 4 spans

Four gothic bays of 8.2 × 36.6 m under double PE, heated to tomato setpoints, each bay its own convex zone joined by air boundaries. Shows how multi-span roofs stay valid for solar distribution.

![Preview](preview.svg)

| Item | Value |
| --- | --- |
| For | Commercial growers, Researchers and students |
| Form | Gothic arch |
| Size | 4 spans of 8.2 m × 36.6 m, gutter 3.05 m, ridge 5.1 m |
| Cover | Double inflated PE film |
| Crop | Tomato (heating 23.9 °C by day, 16.7 °C at night) |
| Air leakage | New double plastic film (1.12 ACH) |
| Vent | 37.9 m² clear opening per zone (13 % of its floor; EP406 asks for 15–20 % per vent row) |
| Climate | Tehran, Iran |
| Measures | Greenhouse Preset, Summer Window, Performance Report |
| Floor | Soil on Kiva ground |
| Heating | Ideal heating, no cooling; the vents cool |

## Key results

Annual run with Tehran, Iran TMYx weather, OpenStudio 3.11.0 (EnergyPlus 25.2.0).

| Result | Value |
| --- | --- |
| Peak greenhouse air temperature | 49.5 °C |
| Lowest greenhouse air temperature | 16.7 °C |
| Hours above 35 °C | 1,438 h |
| Hours below 5 °C | 0 h |
| Heating per floor area | 102.1 kWh/m² |
| Heating, whole greenhouse | 122,619 kWh |
| Infiltration, mean | 1.16 ACH |
| Window ventilation, mean | 8.63 ACH |
| Window ventilation, median open hour | 11.3 ACH |
| Window ventilation, 95th percentile open hour | 47.6 ACH |
| Window ventilation, hourly peak (storm wind) | 116.3 ACH |

EnergyPlus rates the cover at U 3.13 W/m²K, SHGC 0.78 and light transmittance 0.77.

## Modelling choices

- Four bays of 8.2 × 36.6 m: Virtual Grower; gutter 3.05 m (10 ft) is the lower end of UMass; ridge 5.1 m = gutter + span/4, the OSU rule (stated for gable roofs).
- Vent: the highest back facet of each bay; stack height half the rise of the vent (one opening).
- The vent opens above the higher of the crop venting temperature and the day heating setpoint + 4 °C, the lower end of the 4-6 °C that ASAE EP406 asks for the first ventilation stage, so venting never fights the heating.
- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.

## Open and run

1. Download the weather file [IRN_TE_Tehran-Mehrabad.Intl.AP.407540_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_2_Asia/IRN_Iran/TE_Tehran/IRN_TE_Tehran-Mehrabad.Intl.AP.407540_TMYx.2011-2025.zip) (ZIP from climate.onebuilding.org) and unzip it.
2. In OpenStudio Application 1.10 or later, open `T05_gutter_tomato_tehran.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.
3. Run. The Performance Report opens under Results.

Or from the command line, with the EPW copied to `T05_gutter_tomato_tehran/files/`:

```sh
openstudio run -w T05_gutter_tomato_tehran/workflow.osw
```

## Sources

- [Frantz et al. (2010) Virtual Grower, HortTechnology 20(4)](https://ars.usda.gov/ARSUserFiles/50820500/GPRG/2010PublicationsandSummaries/VirtualGrowerSoftware%5BArticle%5D.pdf)
- [UMass Extension: Selecting and building a commercial greenhouse](https://www.umass.edu/agriculture-food-environment/greenhouse-floriculture/fact-sheets/selecting-building-commercial-greenhouse)
- [Oklahoma State HLA-6705: Hobby greenhouses](https://pods.okstate.edu/fact-sheets/HLA-6705pod2013.pdf)
- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.

Made with [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/docs/templates), MIT licence.
