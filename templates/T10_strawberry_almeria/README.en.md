# T10 · Strawberry house with a night screen

A 12 m DIN-style gable house of double PE with a night energy screen, heated to the Ohio State strawberry setpoints (20 °C day, 10 °C night) in mild Almería.

![Preview](preview.svg)

| Item | Value |
| --- | --- |
| For | Commercial growers |
| Form | Gable |
| Size | 12.0 m × 30.5 m, gutter 2.3 m, ridge 5.3 m |
| Cover | Double inflated PE film |
| Crop | Strawberry (heating 20.0 °C by day, 10.0 °C at night) |
| Air leakage | New double plastic film (1.12 ACH) |
| Vent | 54.9 m² clear opening per zone (15 % of its floor; EP406 asks for 15–20 % per vent row) |
| Climate | Almería, Spain |
| Measures | Greenhouse Preset, Summer Window, Performance Report |
| Night screen | Energy screen, medium reflect and transmit (closed 18:00–06:00) |
| Floor | Soil on Kiva ground |
| Heating | Ideal heating, no cooling; the vents cool |

## Key results

Annual run with Almería, Spain TMYx weather, OpenStudio 3.11.0 (EnergyPlus 25.2.0).

| Result | Value |
| --- | --- |
| Peak greenhouse air temperature | 37.8 °C |
| Lowest greenhouse air temperature | 10.0 °C |
| Hours above 35 °C | 51 h |
| Hours below 5 °C | 0 h |
| Heating per floor area | 78.7 kWh/m² |
| Heating, whole greenhouse | 28,797 kWh |
| Infiltration, mean | 1.14 ACH |
| Window ventilation, mean | 20.2 ACH |
| Window ventilation, median open hour | 23.7 ACH |
| Window ventilation, 95th percentile open hour | 113.1 ACH |
| Window ventilation, hourly peak (storm wind) | 230.1 ACH |

EnergyPlus rates the cover at U 3.13 W/m²K, SHGC 0.78 and light transmittance 0.77.

## Modelling choices

- 12 m span, 2.3 m sidewall and 1:2 pitch (ridge 5.3 m): DIN 11536 in von Elsner et al.; length 30.5 m as VT SPES-821.
- The vent opens above the higher of the crop venting temperature and the day heating setpoint + 4 °C, the lower end of the 4-6 °C that ASAE EP406 asks for the first ventilation stage, so venting never fights the heating.
- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.

## Open and run

1. Download the weather file [ESP_AN_Almeria.AP.084870_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_6_Europe/ESP_Spain/AN_Andalusia/ESP_AN_Almeria.AP.084870_TMYx.2011-2025.zip) (ZIP from climate.onebuilding.org) and unzip it.
2. In OpenStudio Application 1.10 or later, open `T10_strawberry_almeria.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.
3. Run. The Performance Report opens under Results.

Or from the command line, with the EPW copied to `T10_strawberry_almeria/files/`:

```sh
openstudio run -w T10_strawberry_almeria/workflow.osw
```

## Sources

- [von Elsner et al. (2000) Review of structural and functional characteristics of greenhouses in European Union countries, part II](https://www.ceac.arizona.edu/sites/default/files/REVIEW%20PART%202.pdf)
- [Virginia Tech SPES-821: Greenhouse glazing and structures](https://www.pubs.ext.vt.edu/content/dam/pubs_ext_vt_edu/spes/spes-821/SPES-821.pdf)
- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.

Made with [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/docs/templates), MIT licence.
