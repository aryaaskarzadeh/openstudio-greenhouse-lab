# Validation record — updated 2026-12-11

## Automated coverage

54 Python unittest cases: SQL schema/corruption, dynamic zone names, timestep priority, warmup exclusion, leap calendar, missing samples, Fahrenheit/Kelvin conversion, energy conservation, unequal intervals, duplicate/overlapping records, bounded candidates, comfort-constrained selection, no false winner, HTTP upload/report export, local origin checks, path restrictions and escaped report data.

Node tests include localization, direction, constrained selection and weighted monthly temperatures, summed interval energy, date filters, day/night selection and separate calendar years.

OpenStudio SDK acceptance: custom zone names, water/concrete/brick/stone presets, preserved heat capacity, idempotent application, mass in other zones preserved, summer deployment/winter retraction, cross-year summer dates and no shade over operable windows. Run separately with `openstudio tests/sdk_acceptance.rb`. Standard CI does not contain OpenStudio.

Skill validation checks frontmatter and packaging; it is not proof of engineering correctness. UI checks are recorded separately from unit tests. Do not equate passing tests with calibrated physical predictions.

## Real model regression (private source retained locally)

OpenStudio SDK 3.11.0 / EnergyPlus 25.2.0, Rasht EPW, same 40 m² conditioned room and 15 m² unconditioned sunspace, same thermostat schedules, same EPW hash and native-timestep calendar in every case. Source OSM hash verified unchanged. Balanced winter transfer 318 CFM and existing seasonal screen/window controls retained.

| Case | Heating thermal kWh | Cooling thermal kWh | Sunspace peak °C | Hours outside 5–35°C |
|---|---:|---:|---:|---:|
| Baseline, seasonal shade | 622.9411 | 956.9348 | 39.3311 | 15.6667 |
| Two 200 L water units | 614.9521 | 954.1214 | 38.8720 | 14.1667 |
| Four 200 L water units | 607.5963 | 951.4451 | 38.4700 | 14.1667 |

All three runs completed with zero Severe Errors; each retained nine non-severe EnergyPlus warnings. All had 8760 covered hours and room range approximately 21–27°C. Four units had the lowest total thermal demand **among these three cases** under room 20–28°C with 0 allowed violation hours and sunspace 5–35°C with 24 allowed hours. This is not a hard 35°C peak cap: the allowance explicitly permits some overheating. A stricter zero-hour greenhouse condition yields no valid winner in this set.

Remaining work for a calibrated design: real barrel/product properties, measured temperatures, airflow pressure/fan power/cost, equipment capacity/efficiency, moisture/comfort, detailed radiation/placement and structural capacity. Current water model omits freezing, stratification, circulation and evaporation. The original source model and weather are not licensed by this repository.

## Own-model final control sweep — 2026-12-11

Six additional cases combined four 200 L equivalent water units with transfer rates 159/318 CFM and room-transfer cutoffs 21.5/22.5/23.5°C. Thermostat schedules stayed at 21/27°C. The selected 318 CFM / 23.5°C case used 595.7386367411591 heating and 951.4177764633806 cooling thermal kWh, with sunspace peak 38.302563733573685°C and 13.1666666667 hours outside 5–35°C. Room 20–28°C violations were zero. It satisfies the declared 24-hour sunspace allowance, not a hard 35°C maximum. This is a bounded comparison, not a global optimum.

The final native workflow completed all four measures successfully, with 12 non-severe EnergyPlus warnings and zero Severe Errors. Native 52,560-timestep flow checks verified zero internal transfer in the warm season, zero outdoor window ventilation in the cold season and zero winter transfer outside the configured daytime hours. Hourly CSV has 8,760 rows and 13 series; heating/cooling sums match SQL. Source-model hash remained unchanged. Geometry counts remained two spaces, 12 surfaces and 11 subsurfaces; one owned equivalent-mass instance is in the greenhouse. Structural capacity is unverified.

The bundled official Python 3.13.17 runtime also passed the 42 Python tests. The full unsuppressed Bandit report contains zero High, zero Medium and two Low findings, reviewed in SECURITY.md. CI configuration exists locally; GitHub Actions has not run because publication is pending. No claim of full penetration testing or independent engineering validation is made.

## HTTP integration on a private Rasht model

Uploaded the two-zone OSM and EPW via the local API, simulated three annual cases with a common 318 CFM transfer and 23.5°C cutoff and existing shade, and verified selection, hourly report data, standalone HTML and ZIP integrity. The heating loads for zero, two and four equivalent water units were 609.98, 602.62 and 595.74 thermal kWh respectively. This baseline uses the revised cutoff, unlike the earlier inventory comparison. Browser interaction is separate.

## UI status

Verified the local static site in the in-app browser, including English default, Persian switching, the zero-hour case with no eligible design, and the 168-hour offline sample. Hiding one zone and selecting daytime persisted when switching back to English. Two temperature paths and both load bars remained visible. A separate live desktop file chooser and an independent Windows installation are still unverified. HTTP upload and standalone report export are tested.

## Greenhouse Lab 0.3 — standalone regression

A single-zone test enclosure named Bay A West was adapted from a 40 m² box with added glazing, no thermostat and no ideal loads. It retained stale output requests for the old zone name. The new wildcard request supplied the actual zone data. Baseline and combined four-unit water mass plus seasonal screen simulations both covered 8,760 hours. HVAC loads were zero, as expected. Peak temperature fell from 51.61 to 36.19 °C and degree-hours outside 5–35 °C fell from 29,825.58 to 97.70. This is a functional test with a permissive 8,760-hour allowance. Both cases exceed a 24-hour allowance (3,857.17 and 236.50 hours). The test geometry and weather are local fixtures. These values do not predict the performance of other greenhouses.

## Native OpenStudio workflow checks

OpenStudio CLI 3.11.0 and EnergyPlus 25.2 executed all three native measures together on the one-zone fixture with a 0.75 m² equivalent opening, two water units and a seasonal shade. All three steps succeeded, with 17 EnergyPlus warnings and zero severe errors. The attached Rasht workflow retained its existing transfer and natural ventilation measures and added the mass measure and report alongside OpenStudio Results. All five steps succeeded, with 12 warnings and zero severe errors. Warnings included missing design days, default ground temperatures and unused construction or meter requests. These examples test integration, not calibration.

Each native report contained 8,760 hourly records per zone and an outdoor series. Room sensible heating and cooling summed to 595.74 and 951.42 kWh in the attached example. Run `openstudio tests/native_measures.rb` to check a synthetic model, including cross-year dates, invalid inputs, overlapping ventilation prevention and repeated application. The GUI library refresh and other SDK versions require separate verification.
