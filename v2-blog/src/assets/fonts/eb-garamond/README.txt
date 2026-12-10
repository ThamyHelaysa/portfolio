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
    --unicodes="U+0000-00FF,U+2000-206F,U+2122,U+2190-2193,U+2197" \
    --layout-features="kern,liga,smcp,c2sc,onum,lnum,pnum,tnum,frac,numr,dnom,mark,mkmk,ccmp,locl" \
    --flavor=woff2 --no-hinting \
    --output-file="eb-garamond-$(echo "$w" | tr A-Z a-z).woff2"
done
```

Unicode: Latin, Latin-1 and General Punctuation, plus ™ and the arrows the site
uses (→ ↗). Hinting is dropped: smaller files, and browsers don't need it.
