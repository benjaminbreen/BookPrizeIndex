# Fonts

These are the site's web fonts, stored here so that builds do not download them.
`app/layout.tsx` loads them with `next/font/local`.

Each file is the Latin subset served by Google Fonts (fonts.gstatic.com) in December 2026.
All are licensed under the SIL Open Font License 1.1.

| File | Family | Weights |
| --- | --- | --- |
| `atkinson-hyperlegible-next.woff2` | Atkinson Hyperlegible Next | 400–700 (variable) |
| `atkinson-hyperlegible-mono.woff2` | Atkinson Hyperlegible Mono | 400–500 (variable) |
| `newsreader.woff2` | Newsreader | 300–600 (variable, with optical size) |
| `public-sans.woff2` | Public Sans | 400–600 (variable) |
| `im-fell-english.woff2` | IM Fell English | 400 |
| `im-fell-english-sc.woff2` | IM Fell English SC | 400 |

To add a weight or character set, download the matching file from the Google Fonts
CSS API (`https://fonts.googleapis.com/css2?family=...`) and update `app/layout.tsx`.
