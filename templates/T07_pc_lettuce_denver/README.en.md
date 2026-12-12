# T07 · Twin-wall polycarbonate lettuce house

A 9.1 × 30.5 m gable house of 8 mm twin-wall polycarbonate, held at the Cornell hydroponic lettuce setpoints (24 °C day, 19 °C night) in Denver.

![Preview](preview.svg)

| Item | Value |
| --- | --- |
| For | Commercial growers, Researchers and students |
| Form | Gable |
| Size | 9.1 m × 30.5 m, gutter 1.8 m, ridge 4.08 m |
| Cover | Twin-wall polycarbonate 8 mm |
| Crop | Lettuce, hydroponic (Cornell research setpoints) (heating 24.0 °C by day, 19.0 °C at night) |
| Air leakage | New glass or fibreglass (0.75 ACH) |
| Vent | 41.6 m² clear opening per zone (15 % of its floor; EP406 asks for 15–20 % per vent row) |
| Climate | Denver, USA |
| Measures | Greenhouse Preset, Summer Window, Performance Report |
| Floor | Soil on Kiva ground |
| Heating | Ideal heating, no cooling; the vents cool |

## Key results

Annual run with Denver, USA TMYx weather, OpenStudio 3.11.0 (EnergyPlus 25.2.0).

| Result | Value |
| --- | --- |
| Peak greenhouse air temperature | 41.4 °C |
| Lowest greenhouse air temperature | 19.0 °C |
| Hours above 35 °C | 191 h |
| Hours below 5 °C | 0 h |
| Heating per floor area | 388.4 kWh/m² |
| Heating, whole greenhouse | 107,795 kWh |
| Infiltration, mean | 0.78 ACH |
| Window ventilation, mean | 14.4 ACH |
| Window ventilation, median open hour | 27.5 ACH |
| Window ventilation, 95th percentile open hour | 131 ACH |
| Window ventilation, hourly peak (storm wind) | 276.8 ACH |

EnergyPlus rates the cover at U 3.3 W/m²K, SHGC 0.81 and light transmittance 0.8.

## Modelling choices

- 9.1 × 30.5 m with a 1.8 m sidewall: VT SPES-821; ridge 4.08 m from the 6:12 pitch (26.6°) of Purdue HO-346.
- Infiltration: EP406 has no polycarbonate class; the new glass or fibreglass class is used.
- Vent: the leeward roof window; stack height half the rise of the vent (one opening).
- The vent opens above the higher of the crop venting temperature and the day heating setpoint + 4 °C, the lower end of the 4-6 °C that ASAE EP406 asks for the first ventilation stage, so venting never fights the heating.
- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.

## Open and run

1. Download the weather file [USA_CO_Denver.Intl.AP.725650_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_4_North_and_Central_America/USA_United_States_of_America/CO_Colorado/USA_CO_Denver.Intl.AP.725650_TMYx.2011-2025.zip) (ZIP from climate.onebuilding.org) and unzip it.
2. In OpenStudio Application 1.10 or later, open `T07_pc_lettuce_denver.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.
3. Run. The Performance Report opens under Results.

Or from the command line, with the EPW copied to `T07_pc_lettuce_denver/files/`:

```sh
openstudio run -w T07_pc_lettuce_denver/workflow.osw
```

## Sources

- [Virginia Tech SPES-821: Greenhouse glazing and structures](https://www.pubs.ext.vt.edu/content/dam/pubs_ext_vt_edu/spes/spes-821/SPES-821.pdf)
- [Purdue HO-346 (Nemali): Greenhouse structures](https://edustore.purdue.edu/media/wysiwyg/downloads/pubs/HO/HO-346-W.pdf)
- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.

Made with [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/docs/templates), MIT licence.
