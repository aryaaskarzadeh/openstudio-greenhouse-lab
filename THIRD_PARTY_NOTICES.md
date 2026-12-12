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


## EnergyPlus datasets

The template library (`templates/data/covers.json`, `screens.json` and `materials.json`, and the measures' `resources/greenhouse_data.json` generated from them) copies property values of these objects from the EnergyPlus datasets (https://github.com/NREL/EnergyPlus/tree/develop/datasets): `CLEAR 3MM` and `LOW IRON 4MM` (WindowGlassMaterials.idf), `AIR 13MM` (WindowGasMaterials.idf), `MEDIUM REFLECT - MEDIUM TRANS SHADE` and `HIGH REFLECT - LOW TRANS SHADE` (WindowShadeMaterials.idf), and `F08 Metal surface`, `M01 100mm brick`, `I02 50mm insulation board` and `M14a 100mm heavyweight concrete` (ASHRAE_2005_HOF_Materials.idf). The soil uses the default soil properties of `Foundation:Kiva:Settings`. The following terms apply.

EnergyPlus, Copyright (c) 1996-present, The Board of Trustees of the University of Illinois, The Regents of the University of California, through Lawrence Berkeley National Laboratory (subject to receipt of any required approvals from the U.S. Dept. of Energy), Oak Ridge National Laboratory, managed by UT-Battelle, Alliance for Energy Innovation, LLC, and other contributors. All rights reserved.

NOTICE: This Software was developed under funding from the U.S. Department of Energy and the U.S. Government consequently retains certain rights. As such, the U.S. Government has been granted for itself and others acting on its behalf a paid-up, nonexclusive, irrevocable, worldwide license in the Software to reproduce, distribute copies to the public, prepare derivative works, and perform publicly and display publicly, and to permit others to do so.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

(1) Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

(2) Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

(3) Neither the name of the University of California, Lawrence Berkeley National Laboratory, the University of Illinois, U.S. Dept. of Energy nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

(4) Use of EnergyPlus(TM) Name. If Licensee (i) distributes the software in stand-alone form without changes from the version obtained under this License, or (ii) Licensee makes a reference solely to the software portion of its product, Licensee must refer to the software as "EnergyPlus version X" software, where "X" is the version number Licensee obtained under this License and may not use a different name for the software. Except as specifically required in this Section (4), Licensee shall not use in a company name, a product name, in advertising, publicity, or other promotional activities any name, trade name, trademark, logo, or other designation of "EnergyPlus", "E+", "e+" or confusingly similar designation, without the U.S. Department of Energy's prior written consent.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.


## Weather data (linked, not redistributed)

The Weather files page and `web/data/weather/stations.json` link to TMYx weather files by Linda K. Lawrie and Drury B. Crawley, published at https://climate.onebuilding.org ("Copyright Climate.OneBuilding. All Rights Reserved"). No licence for redistribution is published, so this repository and the site hold no copies: they store only each station's public URL and facts read from its EPW and STAT headers (location, elevation, ASHRAE climate zone, Köppen class, design temperatures, degree-days). Citation: Lawrie, Linda K, Drury B Crawley. 2026. Development of Global Typical Meteorological Years (TMYx). https://climate.onebuilding.org
