# T09 · Traditional low wood-framed PE greenhouse

A low gable house of single PE on a wood frame, 2 m to the eaves and 2.45 m to the ridge, leaky (3 ACH) and heated for cucumber in Yazd: about a fifth of Iranian greenhouses are of this kind.

![Preview](preview.svg)

| Item | Value |
| --- | --- |
| For | Commercial growers, Researchers and students |
| Form | Gable |
| Size | 8.0 m × 30.5 m, gutter 2.0 m, ridge 2.45 m |
| Cover | Single PE film 0.15 mm |
| Crop | Cucumber (heating 23.9 °C by day, 15.6 °C at night) |
| Air leakage | Old glass or old frame, poor maintenance (3.0 ACH) |
| Vent | 36.6 m² clear opening per zone (15 % of its floor; EP406 asks for 15–20 % per vent row) |
| Climate | Yazd, Iran |
| Measures | Greenhouse Preset, Summer Window, Performance Report |
| Floor | Soil on Kiva ground |
| Heating | Ideal heating, no cooling; the vents cool |

## Key results

Annual run with Yazd, Iran TMYx weather, OpenStudio 3.11.0 (EnergyPlus 25.2.0).

| Result | Value |
| --- | --- |
| Peak greenhouse air temperature | 46.6 °C |
| Lowest greenhouse air temperature | 15.6 °C |
| Hours above 35 °C | 1,413 h |
| Hours below 5 °C | 0 h |
| Heating per floor area | 198.3 kWh/m² |
| Heating, whole greenhouse | 48,380 kWh |
| Infiltration, mean | 3.06 ACH |
| Window ventilation, mean | 11.1 ACH |
| Window ventilation, median open hour | 24.3 ACH |
| Window ventilation, 95th percentile open hour | 98.0 ACH |
| Window ventilation, hourly peak (storm wind) | 195.7 ACH |

EnergyPlus rates the cover at U 6.35 W/m²K, SHGC 0.87 and light transmittance 0.87.

## Modelling choices

- Ridge 2.45 m: the upper end of the wood-framed houses in Rezaei 2026; eaves 2.0 m: the lower end of traditional heights there.
- Span 8 m: the most common large-tunnel width in von Elsner et al.; length 30.5 m as VT SPES-821. Neither is from an Iranian survey.
- Infiltration: the poorly maintained class (2–4 ACH, midpoint 3) stands for a worn film on a wood frame.
- The vent opens above the higher of the crop venting temperature and the day heating setpoint + 4 °C, the lower end of the 4-6 °C that ASAE EP406 asks for the first ventilation stage, so venting never fights the heating.
- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.

## Open and run

1. Download the weather file [IRN_YA_Yazd.Sadooghi.Intl.AP.408210_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_2_Asia/IRN_Iran/YA_Yazd/IRN_YA_Yazd.Sadooghi.Intl.AP.408210_TMYx.2011-2025.zip) (ZIP from climate.onebuilding.org) and unzip it.
2. In OpenStudio Application 1.10 or later, open `T09_traditional_yazd.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.
3. Run. The Performance Report opens under Results.

Or from the command line, with the EPW copied to `T09_traditional_yazd/files/`:

```sh
openstudio run -w T09_traditional_yazd/workflow.osw
```

## Sources

- [Rezaei (2026) Greenhouse types in Iran](https://gppj.araku.ac.ir/article_738240_8e2f5e3f5beeb897935aece656ea0990.pdf)
- [von Elsner et al. (2000) Review of structural and functional characteristics of greenhouses in European Union countries, part II](https://www.ceac.arizona.edu/sites/default/files/REVIEW%20PART%202.pdf)
- [Virginia Tech SPES-821: Greenhouse glazing and structures](https://www.pubs.ext.vt.edu/content/dam/pubs_ext_vt_edu/spes/spes-821/SPES-821.pdf)
- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.

Made with [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/docs/templates), MIT licence.
