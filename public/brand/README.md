# Brand images

The logo files from the style guide v3 (Drive: "logos" folder), cut out to transparent PNGs and
resized for the web:

- `mon-mon-logo.png` - full logo: tilted lemon with the crescent moon, leaf and the MON MON
  wordmark (600px wide). Footer and big spaces.
- `lemon-mark.png` - the lemon alone (256px wide), for small spots.

They are rendered by `src/components/brand/logo.tsx` (`<FullLogo />`) and `lemon-mark.tsx`.
The header uses the typeset `<Logo />` wordmark instead, on purpose. The browser tab icon is
`src/app/icon.png`, made from the lemon mark.
