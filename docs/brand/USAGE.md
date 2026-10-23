# How to use the brand styles (style guide v4)

Source of truth: the owner's "Mon Mon Style Guide v4" (tagline: "Made to match, baby to adult.") and the homepage mockup (both in the shared
Drive folder). Tokens live in `src/app/globals.css`. The storefront takes its layout cues from the
mockup and, where the mockup is silent, from cozyearth.com: calm, image-led, lots of space.

## The three rules

1. **Lots of empty space.** If a layout feels full, take something out.
2. **One green, one lemon.** Text and marks are Olive or Moss. Lemon appears once per layout as a
   small accent fill (a badge wash, the lemon mark), never as text.
3. **Two fonts, no tricks.** No italics, no script, no drop shadows, no gradients.

Also:

- Warm White is the page. Linen separates the chrome (header, footer) and the odd band; Cream and
  Oat are for quiet panels. Olive fills only the announcement bar, the join band and buttons.
- Never write "luxury", "luxe" or "premium". Prices are plain: "From $68".
- Lead with how it feels, not the season: no season label on the hero.
- Say "baby to adult" (the v4 tagline), not "baby to grown-ups".
- No city or home location in customer-facing copy.
- No fabric claims beyond how it feels (soft, silky, breathable). No "cooling", "hypoallergenic".
- The header wordmark is `<Logo />` (typeset MON MON with a short Sage seam). **Don't change it or
  swap it for the image logo.** The full image logo is for the footer and big spaces only.

## Colour tokens

Use as `bg-*`, `text-*`, `border-*`.

| Class suffix | Hex | Use |
|---|---|---|
| `warm-white` | #fbf8f1 | Page background, text on Olive |
| `cream` | #f7f3ea | Soft sections, inputs |
| `linen` | #f4eee0 | Header, footer, alternating bands |
| `oat` | #efeadf | Quiet panels, cards |
| `photo` | #ece6da | Empty photo slots |
| `olive` | #556037 | Headings, buttons, links, announcement bar, join band |
| `olive-deep` | #3e4730 | Hover on Olive |
| `moss` | #49513f | Body text |
| `sage` | #79816b | Icons, dividers; text only at 24px and up |
| `stone` | #6e6852 | Muted text: captions, prices, eyebrows |
| `lemon` | #eed084 | One small accent fill per layout, never text |
| `lemon-soft` | #f4e5c0 | Badges ("Limited run", "New"), notices; Moss text |
| `line` | #e6dfd0 | Hairlines |
| `line-strong` | #d9d1bf | Tag and chip outlines |
| `on-olive`, `on-olive-muted`, `on-olive-line` | | Text, muted text and field borders on Olive |

Older names (`cream-100`, `ink-900`, `ink-600`, `sage-700`...) still work for /admin. Don't use
them in storefront code.

## Type

| Class | Font | Size |
|---|---|---|
| `font-sans` (default) | Jost Regular 400 for everything: body, prices, buttons, nav, small capitals. 500 only for a word of emphasis | |
| `font-display` | Cormorant Garamond 500 (headings) / 600 (wordmark) | |
| `text-display` | | 64/68: rarely |
| `text-h1` | | 48/54. Page titles are 52px in the mockup: `text-[40px] sm:text-[52px]` |
| `text-h2` / `text-h3` / `text-h4` | | 36/42, 28/34, 22/28 |
| `text-lead` / `text-body` / `text-small` / `text-label` | | 18/30, 16/26, 14/22, 12/16 |

Headings are sentence case, Olive, Cormorant 500. Small capitals are allowed only for eyebrows,
nav, badges, tags and footer column titles (the classes below), never for body copy or headings.

## Component classes (`@layer components`)

Tailwind utilities override them, so `className="btn-primary w-full"` works.

| Class | What it is |
|---|---|
| `.container-page` | Page width: max 1280px, 16px gutters on phones, 32px from `sm` |
| `.heading-serif` | Cormorant 500, Olive, line-height 1.12; size with `text-*` |
| `.label-caps` | Eyebrow: Jost 12px capitals, 0.14em, Stone |
| `.nav-caps` | Header nav: Jost 13px capitals, 0.12em (set the colour) |
| `.link-caps` | Quiet underlined text link in capitals ("Our story", "Shop this look", "Size guide") |
| `.btn-primary` | Olive fill, Warm White text, 4px corners, 48px tall |
| `.btn-secondary` | Olive outline and text |
| `.btn-light` | Warm White fill on the Olive band |
| `.tag` | Pill outline (sizes, "Women", "Matches" items) |
| `.chip` | Filter pill, 44px tall; Olive fill when `aria-pressed="true"` or `aria-current` |
| `.badge` | Lemon Soft pill in small capitals, on a photo's top-left corner |
| `.input` | Cream field, `line-strong` border, 4px corners, 48px tall |
| `.card` | Linen panel with a hairline |
| `.photo-frame` | Empty photo slot; set the shape with `aspect-*` |
| `.wordmark` | Header wordmark only. Don't touch |

## Shared components

- `<Logo />` (header wordmark, untouched) and `<FullLogo />` (image logo): `src/components/brand/logo.tsx`
- `<LemonMark size={56} />`: the lemon alone, decorative: `src/components/brand/lemon-mark.tsx`
- `<BrandPhoto name="homeHero" sizes="100vw" className="aspect-…" />`: a fixed lifestyle photo
  spot. The slots and their shot notes are in `src/lib/brand-photos.ts`. Until a photo is added it
  shows an empty panel (with the shot note outside production).
- `<Breadcrumbs items={[{ href: "/", label: "Home" }, { label: "Women" }]} />`
- Icons: `src/components/icons.tsx` (1.5px line icons, 24px grid).
- Chrome, in the root layout: `AnnouncementBar`, `SiteHeader`, `JoinList` (the Olive band, on
  shopping pages only), `SiteFooter`. Pages render only their own content inside `<main>`.
- Shop structure: `src/lib/catalog/shop.ts` lists the audience collections (Women, Men, Kids,
  Baby) and this season's print collections. `getShopTaxonomy()` and `getPrintSummaries()` in
  `src/lib/catalog/queries.ts` read them.

## Layout patterns from the mockup

- Section rhythm: about 96 to 120px between sections on desktop (`pt-24`/`pt-28`), about 64px on phones.
- Listing pages: breadcrumb, then a title row (52px title + one-line intro on the left, item count
  on the right), then a hairline-ruled filter row, then a grid of 4:5 photo cards with
  `gap-8`.
- Card: 4:5 photo (badge top-left), then name (Cormorant 26 to 28px) and price (Jost 14 to 15px,
  Stone) on one baseline row, then a one-line detail, then tags.
- Split panels: photo on one side and copy on the other (`flex-wrap`, so they stack on phones).

## Focus and motion

Keyboard focus is a 2px Olive outline everywhere (Warm White on the Olive band). Don't remove it.
Motion only in answer to a person's action (hover colour, opening a menu); `prefers-reduced-motion`
is respected globally.
