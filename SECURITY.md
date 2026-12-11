# Security scope

This is a local engineering tool, not a hosted multi-user service. The server binds to 127.0.0.1 and validates Host/Origin. Keep that binding; do not expose it on a LAN or reverse proxy without adding authentication and resource isolation.

Uploaded file names do not select filesystem paths: inputs receive random IDs and are stored in the workspace. Routes expose only fixed assets or known job artifacts. Only SQL/CSV/OSM/EPW extensions are accepted in their respective entrypoints. Body size is capped at 250 MiB; CSV parsing is additionally capped at 25 MiB/200,000 rows, SQL at 250 MiB/600,000 native records per selected series and 128 selected series. A corrupt or unexpectedly large file fails explicitly. Do not treat file extensions alone as a trust guarantee.

SQLite is opened read-only with query_only enabled. Query values are bound parameters. Uploaded OSM is model data: the app runs its own Ruby bridge and does not execute uploaded workflow measures. CLI calls use argument arrays without shell=True. Scenario counts and execution time are bounded. Source models are hashed and copied/prepared independently.

Reports insert labels with textContent, and escape `<` in embedded JSON. Results stay local unless the user downloads/shares them. The repository excludes model, EPW, SQL and credential files. The portable Windows runtime is from python.org, with its PSF license, recorded hash and verified PSF Authenticode signature.

Automated tests cover origin/host checks, path restrictions, invalid/oversized input, report injection, data parsing and selection invariants. This is **not** an independent penetration test or a claim that all vulnerabilities are absent. Browser file-chooser automation remains unverified after a browser-control timeout. Use the tool with trusted model inputs and a patched OpenStudio installation. See docs/VALIDATION.md for the exact validation scope.

Bandit 1.9.4 recorded zero High/Medium findings and two Low notices (B404/B603) for the subprocess adapter. Both were reviewed: OpenStudio/EnergyPlus execution is intentional, uses argument arrays without a shell, and uses the installed engine plus toolkit-owned Ruby code. Uploaded workflows/scripts are not executed. The full unsuppressed report is retained in docs/bandit-report.json; CI checks the Medium/High threshold rather than hiding these two Low notices.

Engineering safety is separate: the app does not certify floor loading, structural design, fire safety, installed fan capacity, freezing or physical barrel placement. An equivalent thermal mass is not an installation approval.
