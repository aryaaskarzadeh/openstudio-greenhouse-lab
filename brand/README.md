# Greenhouse Lab brand kit

The mark is the "sunspace section": a flat green tile showing an architect's section of an attached sunspace, with the sun. The source of truth is `web/src/components/logo.tsx`. The files here are exact copies.

| File | Use |
| --- | --- |
| `logo-lg.svg` | Full mark with the sun's ray and the leaf. 32 px and up. |
| `logo-md.svg` | Heavier strokes, larger sun, no ray or leaf. 20 to 31 px. Nav bars, app headers. |
| `logo-sm.svg` | Heaviest strokes. Under 20 px: favicons, tabs, list bullets. |
| `logo-512.png`, `logo-1024.png` | Raster tiles with transparent rounded corners. |
| `logo-square-512.png` | Full-bleed opaque square, no rounded corners, for platforms that round the image themselves (avatars). |
| `social-preview-1280x640.png` | GitHub repository social preview (Settings, Social preview). |
| `wordmark-light.svg`, `wordmark-dark.svg` | Mark plus "Greenhouse Lab". Light is for light backgrounds, dark for dark ones. The text uses the stack Geist, Segoe UI, Inter, Helvetica, Arial. |

## Colours

| Role | Hex |
| --- | --- |
| Tile green | `#13694a` |
| Sun and ray | `#ffc857` |
| Leaf | `#9be3bf` |
| Section lines | `#ffffff` |
| Social background | `#0c2a1e` to `#0a0a0a` |

## Clear space and size

- Keep clear space of at least one quarter of the tile width on every side.
- Use `lg` from 32 px, `md` from 20 to 31 px, and `sm` below 20 px. Never scale `lg` below 32 px.
- Minimum size for the wordmark is 120 px wide.

## Don'ts

- Do not recolour the tile, sun or lines, or add gradients, shadows or outlines.
- Do not rotate, stretch or crop the tile, or change its corner radius.
- Do not redraw the section or move the sun.
- Do not place the mark on a background that makes the green tile hard to see.
- Do not use the mark to suggest endorsement of a product that is not part of Greenhouse Lab.

## Licence

The brand files are released under the MIT licence, like the code (see `LICENSE`). You may use the mark to refer to this project.

## فارسی

نشان «برش آفتاب‌گیر» یک کاشی سبز تخت است که برش معماری یک آفتاب‌گیر چسبیده به ساختمان و خورشید را نشان می‌دهد. منبع اصلی `web/src/components/logo.tsx` است و فایل‌های این پوشه نسخهٔ دقیق آن هستند.

- از `logo-lg.svg` برای اندازهٔ ۳۲ پیکسل و بزرگ‌تر، از `logo-md.svg` برای ۲۰ تا ۳۱ پیکسل و از `logo-sm.svg` برای کمتر از ۲۰ پیکسل استفاده کنید.
- دور نشان دست‌کم یک‌چهارم عرض کاشی فضای خالی بگذارید.
- رنگ‌ها: سبز `#13694a`، خورشید `#ffc857`، برگ `#9be3bf`.
- رنگ یا شکل نشان را تغییر ندهید، آن را نچرخانید، نکشید و سایه یا گرادیان به آن اضافه نکنید.
- مجوز فایل‌های برند مانند کد، MIT است.
