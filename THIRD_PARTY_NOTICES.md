# Third-party notices

The website in `web/` follows the language setup of [Dimah Portfolio](https://github.com/dimah-kz/dimah-portfolio/tree/406da2cf3add1fb461cf2cdc75e9fe899eabafba/src/i18n) (`locales.ts` and the Persian labels of `fumadocs.ts`). The locale module adapts [Dimah Starter config and format](https://github.com/dimah-kz/dimah-starter/tree/d65fd1f5da229a739f7a5ed880729e80c346eb38/packages/i18n/src) and [Dimah Portfolio locales and formats](https://github.com/dimah-kz/dimah-portfolio/tree/406da2cf3add1fb461cf2cdc75e9fe899eabafba/src/i18n). TypeScript annotations and framework dependencies were removed. The toolkit stores preferences in the local browser and uses Gregorian simulation timestamps in UTC. The following terms apply to both source projects.

MIT License

Copyright (c) 2026 dimah-kz

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


## Dimah S3

The website in `web/` is a Next.js, Fumadocs MDX, Tailwind CSS and shadcn/ui (Base UI) app modelled on apps/docs of [dimah-s3](https://github.com/dimah-kz/dimah-s3/tree/0c650489ea084662e82736edcf48d63396884045/apps/docs). It adapts the home and docs layouts, the theme tokens of `src/app/global.css`, the hero and its product window, `spotlight.tsx`, `reveal.tsx`, `motion-provider.tsx`, `src/lib/motion.ts`, `author-quote.tsx`, the GitHub button, the install tabs and the docs page structure. Content, data and screenshots describe OpenStudio.

The CSV viewer adapts the file drop interaction and file sizing helper from [dimah-s3](https://github.com/dimah-kz/dimah-s3/tree/0c650489ea084662e82736edcf48d63396884045). The local preview uses the browser File and Web Crypto APIs. No S3 service, bucket or credentials are required.

The site includes a locally vendored adaptation of @dimah-s3/ui 2.9.5 (css/shadcn.css, src/lib/is-field-target.ts and src/lib/isolate-text.ts). The documentation borrows the quickstart structure, navigation, hero and code window from apps/docs, as well as the Markdown twin, decision sheet and absolute-link pattern from src/lib/llm-intro.ts. JSX and Tailwind-specific directives were translated to static HTML, CSS and JavaScript. The instructions, screenshots and model results describe OpenStudio. The S3 runtime, credentials, analytics and upload services are not used.

Persian text uses Vazirmatn. Copyright 2015 The Vazirmatn Project Authors. See site/OFL.txt for the full SIL Open Font License.

The bundled Geist and Geist Mono Latin subsets are from apps/docs/src/assets/og. Copyright 2024 The Geist Project Authors. See site/geist-OFL.txt for the full SIL Open Font License.

MIT License

Copyright (c) 2026 dimah

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
