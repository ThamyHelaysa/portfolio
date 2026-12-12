# EB Garamond (OFL)

The site's book face (issue #249). From the full release at
https://github.com/octaviopardo/EBGaramond12, commit `106a4a6d`, `fonts/ttf/`.
Not the Google Fonts / Fontsource builds: those drop small caps (`smcp`, `c2sc`)
and old-style figures (`onum`).

Licensed under the SIL Open Font License 1.1 (`OFL.txt`). It declares no
Reserved Font Name, so the subsets keep the name "EB Garamond".

Regular, Italic and SemiBold, subset with fonttools (`pip install fonttools brotli`):

```bash
for w in Regular Italic SemiBold; do
  pyftsubset "EBGaramond-$w.ttf" \
    --unicodes="U+0000-00FF,U+2000-206F,U+2122,U+2190-2193,U+2197,U+2619,U+261C-261E,U+2766-2767" \
    --layout-features="kern,liga,smcp,c2sc,onum,lnum,pnum,tnum,frac,numr,dnom,mark,mkmk,ccmp,locl,swsh" \
    --flavor=woff2 --no-hinting \
    --output-file="eb-garamond-$(echo "$w" | tr A-Z a-z).woff2"
done
```

Unicode: Latin, Latin-1 and General Punctuation, plus ™ and the arrows the site
uses (→ ↗), and the ornaments: hedera ❦ ❧ ☙ (U+2766-2767, U+2619) and the
pointing hands ☜ ☝ ☞ (U+261C-261E). `swsh` keeps the swash capitals: A–Z in
the Italic only (Regular and SemiBold have just a swash Q). Hinting is dropped:
smaller files, and browsers don't need it.

The files are served immutable for a year (netlify.toml), so after a re-subset bump the
`?v=` in css/fonts.css and the preloads in _layouts/base.njk (they must match).
