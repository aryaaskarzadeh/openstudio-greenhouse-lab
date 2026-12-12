# T11 · Lean-to conservatory on a house wall

A 3.66 m deep double-glazed lean-to against the heated wall of a house, kept frost-free at 10 °C for overwintering plants in London. The quick start for architects.

![Preview](preview.svg)

| Item | Value |
| --- | --- |
| For | Architects |
| Form | Lean-to |
| Size | 3.66 m × 8.0 m, gutter 2.4 m, ridge 3.0 m |
| Cover | Double glazing, clear 3 mm + 13 mm air |
| Crop | Home sunspace, intermediate (heating 10.0 °C by day, 10.0 °C at night) |
| Air leakage | Attached sunspace (reference design assumption) (0.5 ACH) |
| Vent | 4.39 m² clear opening per zone (15 % of its floor; EP406 asks for 15–20 % per vent row) |
| Climate | London, UK |
| Measures | Greenhouse Preset, Thermal Mass and Shade, Summer Window, Performance Report |
| Floor | Concrete on Kiva ground |
| Heating | Ideal heating, no cooling; the vents cool |

## Key results

Annual run with London, UK TMYx weather, OpenStudio 3.11.0 (EnergyPlus 25.2.0).

| Result | Value |
| --- | --- |
| Peak greenhouse air temperature | 37.7 °C |
| Lowest greenhouse air temperature | 10.0 °C |
| Hours above 35 °C | 21 h |
| Hours below 5 °C | 0 h |
| Heating per floor area | 31.5 kWh/m² |
| Heating, whole greenhouse | 923 kWh |
| Infiltration, mean | 0.51 ACH |
| Window ventilation, mean | 11.7 ACH |
| Window ventilation, median open hour | 17.9 ACH |
| Window ventilation, 95th percentile open hour | 92.6 ACH |
| Window ventilation, hourly peak (storm wind) | 241.5 ACH |

EnergyPlus rates the cover at U 2.72 W/m²K, SHGC 0.76 and light transmittance 0.81.

## Modelling choices

- Depth 3.66 m (12 ft): upper end of OSU lean-to widths and MSU sunspace depths; length 8 m and heights 2.4 / 3.0 m: the Studio 01 sunspace.
- The house wall is adiabatic (the room behind is held at about the sunspace temperature); a choice.
- Vent: the roof window; stack height half the rise of the vent (one opening).
- The vent opens above the higher of the crop venting temperature and the day heating setpoint + 4 °C, the lower end of the 4-6 °C that ASAE EP406 asks for the first ventilation stage, so venting never fights the heating.
- Water barrels and summer shade as in Studio 01 (two 200 L units, shade 09:00–17:00 from March 23 to October 31).
- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.

## Open and run

1. Download the weather file [GBR_ENG_London-Heathrow.Intl.AP.037720_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_6_Europe/GBR_United_Kingdom/ENG_England/GBR_ENG_London-Heathrow.Intl.AP.037720_TMYx.2011-2025.zip) (ZIP from climate.onebuilding.org) and unzip it.
2. In OpenStudio Application 1.10 or later, open `T11_conservatory_london.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.
3. Run. The Performance Report opens under Results.

Or from the command line, with the EPW copied to `T11_conservatory_london/files/`:

```sh
openstudio run -w T11_conservatory_london/workflow.osw
```

## Sources

- [Oklahoma State HLA-6705: Hobby greenhouses](https://pods.okstate.edu/fact-sheets/HLA-6705pod2013.pdf)
- [Michigan State University E-1791 (1984): Sunspaces](https://archive.lib.msu.edu/DMC/extension_publications/e1791/e1791-1984.pdf)
- [Greenhouse Lab Studio 01 teaching model (this repository)](https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/blob/main/site/Studio-01.osm)
- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.

Made with [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/docs/templates), MIT licence.
