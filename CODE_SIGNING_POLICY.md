# Code signing policy

Free code signing provided by SignPath.io, certificate by SignPath Foundation

Greenhouse Lab's Windows launcher, `OpenStudioGreenhouseLab.exe`, is signed with a certificate that the [SignPath Foundation](https://signpath.org/) issues to open-source projects, using the [SignPath.io](https://signpath.io/) signing service. This page states who may change and release the software, what is signed, and what the software does with your data. The same text is on the website: <https://openstudio-greenhouse-lab.vercel.app/docs/code-signing>.

Until SignPath approves the project and the first signed release is published, releases are not signed, and Windows SmartScreen can warn about an unrecognised app. Each release page says whether its launcher is signed.

## Roles

| Role | What it may do | Who |
| --- | --- | --- |
| Committers and reviewers | Change the source code, review every change from other contributors (pull requests), and review the build scripts and workflows | Arya Askarzadeh ([aryaaskarzadeh](https://github.com/aryaaskarzadeh)) |
| Approvers | Approve each signing request, and so each signed release | Arya Askarzadeh ([aryaaskarzadeh](https://github.com/aryaaskarzadeh)) |

The project has one maintainer, who holds all three roles. A change from anyone else is merged only after the maintainer has reviewed it.

## What is signed

Only binaries that GitHub Actions built from this repository are signed:

- The workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) runs on a GitHub-hosted Windows runner, for a version tag. It compiles `Launcher.cs` into `OpenStudioGreenhouseLab.exe` with the .NET Framework compiler, then submits that file to SignPath, which signs it only if the request comes from this repository's workflow.
- The signed file is `OpenStudioGreenhouseLab.exe`, with the product name "Greenhouse Lab" and the project version in its version resource. The [artifact configuration](.signpath/artifact-configuration.xml) lists it as the only file to sign.
- `python.exe`, `pythonw.exe` and the other files of the bundled Python runtime come from python.org and carry the Python Software Foundation's own signature. They are not re-signed.
- Nothing built on a developer's computer is signed. Every signing request is approved by hand by the approver, who checks that the request belongs to the release being made.
- The workflow creates a draft GitHub release. The approver reviews it and publishes it; nothing is published automatically.

The release page lists a SHA-256 for every file (`Greenhouse-Lab-SHA256.txt`). The archives are built to be reproducible: the same commit gives the same bytes, apart from the signature and the website export.

## Privacy policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

- The companion app runs on your computer and listens on `127.0.0.1` only. It reads the result, model and weather files you choose, and writes only to your results folder and its own settings folder. Nothing is uploaded.
- The only network request the app makes is the update check, and only when you press the button: a GET request to `api.github.com` (the GitHub releases API for this repository). GitHub's [privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) applies to that request.
- The OpenStudio setup helper (`openstudio.py`) contacts `api.github.com` and `github.com` to list and download OpenStudio and EnergyPlus releases, and only when you run it. It checks each download against the SHA-256 that GitHub publishes.
- There is no telemetry, no analytics, no account and no advertising in the app or the launcher.

The website is a static site hosted on Vercel; see [Vercel's privacy policy](https://vercel.com/legal/privacy-policy) for what its servers log.

## Multi-factor authentication

Every maintainer who can change the source, run the release workflow or approve a signing request must use multi-factor authentication on GitHub and on SignPath. Releases need that account's approval in SignPath, so a stolen password alone cannot produce a signed release.

## Reporting a problem

If you think a signed file did not come from this repository, do not run it, and report it at <https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/security/advisories/new> or as an issue. See also [SECURITY.md](SECURITY.md).
