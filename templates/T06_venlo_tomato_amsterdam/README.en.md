# T06 · Venlo glasshouse with an energy screen

Six 4 m Venlo roofs at 23° (three 8 m trellises) of low-iron glass, 7.3 m to the gutter, with a night energy screen and heated tomato in Amsterdam. The Dutch reference greenhouse.

![Preview](preview.svg)

| Item | Value |
| --- | --- |
| For | Commercial growers, Researchers and students |
| Form | Venlo |
| Size | 6 spans of 4.0 m × 45.0 m, gutter 7.3 m, ridge 8.15 m |
| Cover | Low-iron horticultural glass 4 mm |
| Crop | Tomato (heating 23.9 °C by day, 16.7 °C at night) |
| Air leakage | New glass or fibreglass (0.75 ACH) |
| Vent | 27.0 m² clear opening per zone (15 % of its floor; EP406 asks for 15–20 % per vent row) |
| Climate | Amsterdam, Netherlands |
| Measures | Greenhouse Preset, Summer Window, Performance Report |
| Night screen | Energy screen, medium reflect and transmit (closed 18:00–06:00) |
| Floor | Soil on Kiva ground |
| Heating | Ideal heating, no cooling; the vents cool |

## Key results

Annual run with Amsterdam, Netherlands TMYx weather, OpenStudio 3.11.0 (EnergyPlus 25.2.0).

| Result | Value |
| --- | --- |
| Peak greenhouse air temperature | 36.6 °C |
| Lowest greenhouse air temperature | 16.7 °C |
| Hours above 35 °C | 5 h |
| Hours below 5 °C | 0 h |
| Heating per floor area | 534 kWh/m² |
| Heating, whole greenhouse | 576,746 kWh |
| Infiltration, mean | 0.78 ACH |
| Window ventilation, mean | 1.09 ACH |
| Window ventilation, median open hour | 4.2 ACH |
| Window ventilation, 95th percentile open hour | 21.7 ACH |
| Window ventilation, hourly peak (storm wind) | 78.4 ACH |

EnergyPlus rates the cover at U 5.86 W/m²K, SHGC 0.9 and light transmittance 0.91.

## Modelling choices

- Roof 4 m at 23° on 8 m trellises: WUR reference; ridge 8.15 m = 7.3 + 2 × tan 23°; gutter 7.3 m: Prospiant Venlo Pro.
- Length 45 m = ten 4.5 m post bays (von Elsner); the number of bays is a choice.
- Glazed fraction 0.9 matches the about 10 percentage points of light the WUR paper attributes to the structure.
- Vent: the leeward roof window of each 4 m roof; stack height half the rise of the vent (one opening).
- The vent opens above the higher of the crop venting temperature and the day heating setpoint + 4 °C, the lower end of the 4-6 °C that ASAE EP406 asks for the first ventilation stage, so venting never fights the heating.
- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.

## Open and run

1. Download the weather file [NLD_NH_Amsterdam-Schipol.AP.062400_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_6_Europe/NLD_Netherlands/NH_Noord-Holland/NLD_NH_Amsterdam-Schipol.AP.062400_TMYx.2011-2025.zip) (ZIP from climate.onebuilding.org) and unzip it.
2. In OpenStudio Application 1.10 or later, open `T06_venlo_tomato_amsterdam.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.
3. Run. The Performance Report opens under Results.

Or from the command line, with the EPW copied to `T06_venlo_tomato_amsterdam/files/`:

```sh
openstudio run -w T06_venlo_tomato_amsterdam/workflow.osw
```

## Sources

- [Kempkes et al. (2018) light transmission of a Venlo greenhouse, WUR](https://edepot.wur.nl/468912)
- [Prospiant Venlo Pro (manufacturer, 2026)](https://www.prospiant.com/wp-content/uploads/2026/01/Venlo-Pro_2026.pdf)
- [von Elsner et al. (2000) Review of structural and functional characteristics of greenhouses in European Union countries, part II](https://www.ceac.arizona.edu/sites/default/files/REVIEW%20PART%202.pdf)
- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.

Made with [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/docs/templates), MIT licence.
