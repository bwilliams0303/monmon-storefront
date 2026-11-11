# Brand images

The cleaned-up logo files from style guide v4 (Drive "logos" folder: `mon-mon-logo-4x4in.png` and
`mon-mon-lemon-4x4in.png`, 2400px with transparent backgrounds), trimmed and resized for the web:

- `mon-mon-logo.png` - full logo: tilted lemon with the crescent moon, leaf and the MON MON
  wordmark (600px wide). Footer, big spaces, and the top of every order email.
- `lemon-mark.png` - the lemon alone (320px wide), for small spots.

They are rendered by `src/components/brand/logo.tsx` (`<FullLogo />`) and `lemon-mark.tsx`.
The header uses the typeset `<Logo />` wordmark instead, on purpose (owner's choice). The browser
tab icon is `src/app/icon.png`, made from the lemon file.

`og-default.png` (1200x630) is the share picture (Open Graph) for every page without its own: the
full logo on Warm White. Set in `src/lib/share-image.ts`; product pages with a photo share that photo.
