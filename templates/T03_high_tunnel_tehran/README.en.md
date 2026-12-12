# T03 · Unheated high tunnel (Quonset)

A 9 m round-arch high tunnel of single PE film with roll-up sides and no heating, for season extension of leafy greens. Single PE lets long-wave heat escape, so clear nights can be colder inside than out.

![Preview](preview.svg)

| Item | Value |
| --- | --- |
| For | Commercial growers, Researchers and students |
| Form | Quonset (round arch) |
| Size | 9.0 m × 29.3 m, gutter 1.22 m, ridge 3.25 m |
| Cover | Single PE film 0.15 mm |
| Crop | Cool-season leafy greens (spinach, chard) (heating 10.0 °C by day, 7.2 °C at night) |
| Air leakage | New double plastic film (1.12 ACH) |
| Vent | 32.1 m² clear opening per zone (12 % of its floor; EP406 asks for 15–20 % per vent row) |
| Climate | Tehran, Iran |
| Measures | Greenhouse Preset, Summer Window, Performance Report |
| Floor | Soil on Kiva ground |
| Heating | None (free-running) |

## Key results

Annual run with Tehran, Iran TMYx weather, OpenStudio 3.11.0 (EnergyPlus 25.2.0).

| Result | Value |
| --- | --- |
| Peak greenhouse air temperature | 44.0 °C |
| Lowest greenhouse air temperature | -5.7 °C |
| Hours above 35 °C | 760 h |
| Hours below 5 °C | 1,232 h |
| Heating per floor area | 0.0 kWh/m² |
| Heating, whole greenhouse | 0 kWh |
| Infiltration, mean | 1.13 ACH |
| Window ventilation, mean | 17.4 ACH |
| Window ventilation, median open hour | 29.5 ACH |
| Window ventilation, 95th percentile open hour | 139.9 ACH |
| Window ventilation, hourly peak (storm wind) | 278.9 ACH |

EnergyPlus rates the cover at U 6.35 W/m²K, SHGC 0.87 and light transmittance 0.87.

## Modelling choices

- Width 9 m and height 3.25 m: von Elsner et al. metric example; sidewall 1.22 m (4 ft) is the lower end of Cornell; length 29.26 m (96 ft) is the UKY maximum.
- Ridge north–south (front faces east), common for tunnels; a choice.
- Infiltration: EP406 has no single-film class; the new double film class is used.
- Vent: the back sidewall (roll-up side); stack height half the rise of the vent (one opening).
- The vent opens above the higher of the crop venting temperature and the day heating setpoint + 4 °C, the lower end of the 4-6 °C that ASAE EP406 asks for the first ventilation stage, so venting never fights the heating.
- EP406 asks for side vents of 15-20 % of the floor area; one rolled-up side of this tunnel is smaller, so its whole window opens.
- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.

## Open and run

1. Download the weather file [IRN_TE_Tehran-Mehrabad.Intl.AP.407540_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_2_Asia/IRN_Iran/TE_Tehran/IRN_TE_Tehran-Mehrabad.Intl.AP.407540_TMYx.2011-2025.zip) (ZIP from climate.onebuilding.org) and unzip it.
2. In OpenStudio Application 1.10 or later, open `T03_high_tunnel_tehran.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.
3. Run. The Performance Report opens under Results.

Or from the command line, with the EPW copied to `T03_high_tunnel_tehran/files/`:

```sh
openstudio run -w T03_high_tunnel_tehran/workflow.osw
```

## Sources

- [von Elsner et al. (2000) Review of structural and functional characteristics of greenhouses in European Union countries, part II](https://www.ceac.arizona.edu/sites/default/files/REVIEW%20PART%202.pdf)
- [Cornell High Tunnels: Structures](https://blogs.cornell.edu/hightunnels/structures)
- [University of Kentucky CCD-SP-01: Greenhouse structures](https://ccd.uky.edu/sites/default/files/2025-09/updated_ccd-sp-01_greenhouse-structures.pdf)
- [Farm Energy (extension.org): Natural ventilation in high tunnels](https://farm-energy.extension.org/natural-ventilation-in-high-tunnels/)
- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.

Made with [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/docs/templates), MIT licence.
