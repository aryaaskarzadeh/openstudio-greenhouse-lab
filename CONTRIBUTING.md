# Contributing to Greenhouse Lab

Thanks for helping. The project is MIT-licensed and has one maintainer, so a small,
tested change with a clear description is the easiest to review.

## Report a bug or ask for something

Open an issue and pick the bug report or feature request form. For a bug, attach
`eplusout.err`, the Model Doctor `doctor.json`, your OpenStudio version and your
operating system. For general OpenStudio questions, [Unmet Hours](https://unmethours.com/)
is the better place. Security problems: see [SECURITY.md](SECURITY.md).

## Moving the site to a new domain

The site origin is written in many tracked files. `python tools/site/switch_domain.py --to https://example.org`
lists every file it would change (a dry run); add `--write` to apply it, then follow the
checklist it prints. It leaves `CHANGELOG.md`, lock files and GitHub URLs alone.

## Change the code or the docs

1. Fork the repository and make a branch.
2. Make the change, with a test where it can have one. A measure's argument names are
   a contract: `tests/test_measure_contract.py --update` rewrites the snapshot after a
   deliberate change.
3. Run the tests CI runs (`.github/workflows/tests.yml`), from the repository root:

   ```bash
   python -m unittest discover -s tests -v
   node tests/test_web.js
   ```

   With OpenStudio installed, also run each Ruby test on its own, as CI does:

   ```bash
   for test in tests/*.rb; do openstudio "$test"; done
   ```

   For the website, in `web/`:

   ```bash
   npx --yes pnpm@12.5.1 install --frozen-lockfile
   npx --yes pnpm@12.5.1 run types:check
   npx --yes pnpm@12.5.1 run build
   ```

4. Open a pull request that says what changed and why.

The documentation is in `web/content/docs/`, in English (`*.mdx`) and Persian
(`*.fa.mdx`). Keep both in step.
