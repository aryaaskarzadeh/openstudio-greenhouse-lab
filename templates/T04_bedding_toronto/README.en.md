# T04 · Heated bedding-plant house (gothic, double PE)

A freestanding 9.1 × 54.9 m gothic house of inflated double PE, heated for bedding plants and hanging baskets through a cold Toronto spring. The template for heating-energy questions.

![Preview](preview.svg)

| Item | Value |
| --- | --- |
| For | Commercial growers |
| Form | Gothic arch |
| Size | 9.14 m × 54.9 m, gutter 1.22 m, ridge 3.76 m |
| Cover | Double inflated PE film |
| Crop | Bedding plants and hanging baskets (heating 18.3 °C by day, 15.6 °C at night) |
| Air leakage | New double plastic film (1.12 ACH) |
| Vent | 64.9 m² clear opening per zone (13 % of its floor; EP406 asks for 15–20 % per vent row) |
| Climate | Toronto, Canada |
| Measures | Greenhouse Preset, Summer Window, Performance Report |
| Floor | Soil on Kiva ground |
| Heating | Ideal heating, no cooling; the vents cool |

## Key results

Annual run with Toronto, Canada TMYx weather, OpenStudio 3.11.0 (EnergyPlus 25.2.0).

| Result | Value |
| --- | --- |
| Peak greenhouse air temperature | 34.7 °C |
| Lowest greenhouse air temperature | 15.6 °C |
| Hours above 35 °C | 0 h |
| Hours below 5 °C | 0 h |
| Heating per floor area | 271.1 kWh/m² |
| Heating, whole greenhouse | 136,044 kWh |
| Infiltration, mean | 1.16 ACH |
| Window ventilation, mean | 6.61 ACH |
| Window ventilation, median open hour | 14.6 ACH |
| Window ventilation, 95th percentile open hour | 70.9 ACH |
| Window ventilation, hourly peak (storm wind) | 180.3 ACH |

EnergyPlus rates the cover at U 3.13 W/m²K, SHGC 0.78 and light transmittance 0.77.

## Modelling choices

- Length 54.9 m: the Virtual Grower single-span double PE house; width 9.14 m, sidewall 1.22 m and apex 3.76 m: Gothic Arch Greenhouses (manufacturer) 30 ft model.
- Vent: the highest back facet; stack height half the rise of the vent (one opening).
- The vent opens above the higher of the crop venting temperature and the day heating setpoint + 4 °C, the lower end of the 4-6 °C that ASAE EP406 asks for the first ventilation stage, so venting never fights the heating.
- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.

## Open and run

1. Download the weather file [CAN_ON_Bishop-Toronto.City.AP.712650_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_4_North_and_Central_America/CAN_Canada/ON_Ontario/CAN_ON_Bishop-Toronto.City.AP.712650_TMYx.2011-2025.zip) (ZIP from climate.onebuilding.org) and unzip it.
2. In OpenStudio Application 1.10 or later, open `T04_bedding_toronto.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.
3. Run. The Performance Report opens under Results.

Or from the command line, with the EPW copied to `T04_bedding_toronto/files/`:

```sh
openstudio run -w T04_bedding_toronto/workflow.osw
```

## Sources

- [Frantz et al. (2010) Virtual Grower, HortTechnology 20(4)](https://ars.usda.gov/ARSUserFiles/50820500/GPRG/2010PublicationsandSummaries/VirtualGrowerSoftware%5BArticle%5D.pdf)
- [Gothic Arch Greenhouses: Gothic high tunnel (manufacturer)](https://gothicarchgreenhouses.com/gothic-high-tunnel)
- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.

Made with [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/docs/templates), MIT licence.
