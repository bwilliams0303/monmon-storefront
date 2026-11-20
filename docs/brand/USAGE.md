# How to use the brand styles (style guide v4)

Source of truth: the owner's "Mon Mon Style Guide v4" (tagline: "Made to match, baby to adult.") and the homepage mockup (both in the shared
Drive folder). Tokens live in `src/app/globals.css`. The storefront takes its layout cues from the
mockup and, where the mockup is silent, from cozyearth.com: calm, image-led, lots of space.

## The three rules

1. **Lots of empty space.** If a layout feels full, take something out.
2. **One green, one lemon.** Text and marks are Olive or Moss. Lemon appears once per layout as a
   small accent fill (a badge wash, the lemon mark), never as text.
3. **Two fonts, no tricks.** No italics, no script, no drop shadows, no gradients.

**Deliberate exceptions on the home page (owner approved 2026-11-07).** The home page opens "lights
down": a full-width Olive Deep hero with a huge Cormorant headline and a very large lemon (cropped by
the panel edge), then one band per print that gets lighter (Olive, Linen, Warm White), then Warm
White for the close. That breaks the 80/15/5 balance, the "small lemon" rule and the usual type
sizes (headline up to 120px, print names up to 112px) on purpose. It applies to the home page and `/details`, which
uses the same dark-to-light bands (Olive Deep opening, no lemon; headline up to 120px, section headings and closing line up to 88px).

Also:

- Warm White is the page. Linen separates the footer and the odd band; Cream and
  Oat are for quiet panels. Olive fills only the join band and buttons. The sticky banner and navbar are Olive Night
  (`olive-night`) with Warm White text.
- Never write "luxury", "luxe" or "premium". Prices are plain: "From $68".
- Lead with how it feels, not the season: no season label on the hero.
- Say "baby to adult" (the v4 tagline), not "baby to grown-ups".
- No city or home location in customer-facing copy.
- No fabric claims beyond how it feels (soft, smooth, breathable). No "cooling", "hypoallergenic".
- The header wordmark is `<Logo />` (typeset MON MON in Warm White on the dark navbar, with a short on-olive-line seam). **Don't change it or
  swap it for the image logo.** The full image logo is for the footer and big spaces only.

## Colour tokens

Use as `bg-*`, `text-*`, `border-*`.

| Class suffix | Hex | Use |
|---|---|---|
| `warm-white` | #fbf8f1 | Page background, text on Olive |
| `cream` | #f7f3ea | Soft sections, inputs |
| `linen` | #f4eee0 | Footer, alternating bands, the light menu panels |
| `oat` | #efeadf | Quiet panels, cards |
| `photo` | #ece6da | Empty photo slots |
| `olive` | #556037 | Headings, buttons, links, join band |
| `olive-deep` | #3e4730 | Hover on Olive |
| `moss` | #49513f | Body text |
| `sage` | #79816b | Icons, form-field borders, dividers; text only at 24px and up |
| `stone` | #6b6550 | Muted text: captions, prices, eyebrows, placeholders |
| `lemon` | #eed084 | One small accent fill per layout, never text |
| `lemon-soft` | #f4e5c0 | Badges ("Limited run", "New"), notices; Moss text |
| `christmas-red` | #a5282b | **Only** the temporary "Gift Guide - 15% Off" nav link (Christmas Red in the light phone menu panel; Lemon text on the dark navbar) and the price charged on a sale (`<Price>`, the cart's free-bandana line), as text on a light surface (Warm White, Cream, Linen, Oat, Photo). Never an accent, fill or button colour. On the Olive home band the sale price sits in a Warm White pill. The token stays after the holidays; only the Gift Guide link is temporary (remove it, with `GIFT_GUIDE_LINK` in `src/lib/nav.ts`) |
| `line` | #e6dfd0 | Hairlines (decoration only) |
| `line-strong` | #d9d1bf | Tag and chip outlines (decoration only; never the only edge of a field) |
| `on-olive`, `on-olive-muted`, `on-olive-line` | #fbf8f1, #e6dfd0, #b4bba3 | Text, muted text and field borders on Olive |

The older names from the first brand pass (`cream-100`, `ink-900`, `ink-600`, `sage-700`...) are gone; /admin uses the names above too.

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
| `.btn-light` | Warm White fill on the Olive band. Add `.btn-xl` for the hero button (64px tall, 280px wide from `sm`, full width on phones, 19px text) |
| `.carousel-btn` | 44px round button (Warm White, Olive icon) under a home photo stack or the "Follow us!" row: previous, pause or play, next |
| `.photo-print` | A photo on a cream mat (`print-mat`, `print-edge`) with a caption under it and the soft `--shadow-print` (the one approved shadow). Used by the home stacks, the "Follow us!" row and the details photo; reuse it on other pages |
| `.tag` | Pill outline (sizes, "Women", "Also in" items) |
| `.chip` | Filter pill, 44px tall; Olive fill when `aria-pressed="true"` or `aria-current`. With `.chip-on-olive` (home Olive band) the selected chip is a Warm White fill with Olive text |
| `.badge` | Lemon Soft pill in small capitals, on a photo's top-left corner |
| `.input` | Cream field, Sage border, 4px corners, 48px tall |
| `.card` | Linen panel with a hairline |
| `.photo-frame` | Empty photo slot; set the shape with `aspect-*` |
| `.wordmark` | Header wordmark only. Don't touch |

## Shared components

- `<Logo />` (header wordmark, untouched) and `<FullLogo />` (image logo): `src/components/brand/logo.tsx`
- `<LemonMark size={56} />`: the lemon alone, decorative: `src/components/brand/lemon-mark.tsx`
- `<BrandPhoto name="homeHero" sizes="100vw" className="aspect-…" />`: a fixed lifestyle photo
  spot. The slots and their shot notes are in `src/lib/brand-photos.ts`. Until a photo is added it
  shows an empty panel (with the shot note outside production).
- `<PageTitleBand title="Women" intro="One line." breadcrumbs={[...]} aside={<p>12 items</p>}>children</PageTitleBand>`
  (`src/components/page-title-band.tsx`): the Hedgerow page frame. A full-width Olive Deep band under the sticky header holding the page's
  one `h1` (Cormorant 500, Warm White, 44px on phones up to 84px), an optional intro (On-Olive Muted), optional breadcrumbs, an optional right-hand slot and optional
  `children` under the intro. Everything under the band sits on light surfaces. Anything you put in the band must be readable on Olive Deep: the shared notes
  (`HolidayShippingNote`, `FreeBandanaNote`) and `Breadcrumbs` take `tone="dark"`. Used by the shop listings (`CatalogListing`) and search; content pages should reuse it.
- `<Breadcrumbs items={[{ href: "/", label: "Home" }, { label: "Women" }]} />` (`tone="dark"` on an Olive band)
- Icons: `src/components/icons.tsx` (1.5px line icons, 24px grid).
- Chrome, in the root layout: `AnnouncementBar` (the rotating banner, dark Olive Night), `SiteHeader` (dark Olive Night navbar), `JoinList` (the Olive band, on
  shopping pages only), `SiteFooter`. Pages render only their own content inside `<main>`.
- Shop structure: `src/lib/catalog/shop.ts` lists the audience collections (Women, Men, Kids,
  Baby) and this season's print collections. `getShopTaxonomy()` and `getPrintSummaries()` in
  `src/lib/catalog/queries.ts` read them.

## Home page

Order: hero, one print band per print, "In the details", "Our story", then the shop chrome
(`src/app/page.tsx`).

- **Hero.** `VideoHero` (`src/components/home/video-hero.tsx`): a slow family video with a small olive-night text panel (80% opacity) in the bottom-left corner. The server renders the poster (`public/photos/hero-poster.jpg`) as the first paint; `HeroVideoPlayer` adds the `<video>` after load (never with reduced motion; phones get `hero-720.mp4`, wider screens WebM then MP4 1080) and has a 44px pause button. The files live in the images bucket under `site/hero/v1/` (`src/lib/hero-video/urls.ts`); upload locally with `npm run media:upload-hero -- <folder>`. The headline is Christmas through 31 Dec, then "Soft nights and slow mornings." (`src/lib/hero-video/headline.ts`).
- **Print bands** (`print-bands.tsx`, `print-carousel.tsx`). The prints come in the order of `PRINT_ORDER` in `src/lib/catalog/shop.ts` (Pine & Ornament, Alpine Deer, Blossom; any other print follows by id), which also orders the shop's filter chips. Each print gets a band, lighter than the
  one before. **The price follows the photo:** each cut has its own lowest price (`PrintSlide.from`, products in both the print and the cut; Dog shows the bandana price), shown as "From <price>" in the band's text column; a print-wide From (without Dog) is used for a slide with no cut. It changes with autoplay, previous and next, swipe and chip hover, and is announced only when previous or next is pressed. The line's height is reserved, so nothing jumps. On the Olive band a sale price sits in a Warm White pill, since red and Stone do not read on Olive. The photo is a carousel of the photos of active products in that print, cut by cut in
  header order (max 4 per cut, 16 per print, `getPrintSummaries().slides`). Uploading a photo on a
  product adds it automatically. The chip of the cut on show is marked (`aria-current`); hovering or
  focusing a chip jumps to that cut. It plays only while on screen and the tab is visible, pauses on
  hover and focus, can be paused with the 44px button, swipes on phones, and does not play with
  `prefers-reduced-motion`. Without JavaScript it shows the first photo.
- **In the details** (`details.tsx`): three cards linking to `/details#collar`, `#fabric` and `#romper`.
- **/details** (`src/app/details/page.tsx`, copy in `src/lib/details-content.ts`): the page the three cards link to (`#fabric`, `#collar`, `#romper`). `details-content.test.ts` bans forbidden words from its copy.
- **Our story** (`story-teaser.tsx`): the close of the page, on Warm White: a small picture (the About page's `about` photo slot, 320px wide from `sm`, stacked above the words on phones), the label "Our story", "It started with our daughter." and two sentences from the About page, then a "Learn more" link to `/about`.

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

## Accessibility (WCAG 2.1 AA)

The target is WCAG 2.1 level AA. Three automated checks guard it, so a change that breaks it fails CI:

- `src/lib/design/contrast.test.ts` reads the tokens from `globals.css` and checks every
  text/background pair below. Add a pair there when you use a new combination.
- `e2e/a11y.spec.ts` runs axe-core (WCAG 2.0/2.1 A and AA, WCAG 2.2 target size, best practices) on the
  storefront, account and admin pages.
- `e2e/a11y-keyboard.spec.ts` checks the skip link, mobile menu, menus, focus rings, 320px reflow,
  page titles and heading order using the keyboard only.

### Contrast ratios (AA: 4.5 normal text, 3 large text, icons, field borders and focus rings)

| Pair | Ratio | Use |
|---|---|---|
| Moss on Warm White / Cream / Linen / Oat / Photo | 7.8 / 7.5 / 7.2 / 6.9 / 6.7 | Body text |
| Olive on Warm White / Linen / Photo | 6.4 / 5.8 / 5.4 | Headings, links, secondary buttons |
| Stone on Warm White / Cream / Linen / Oat / Photo | 5.5 / 5.3 / 5.0 / 4.9 / 4.7 | Captions, prices, placeholders |
| Stone on Lemon Soft | 4.7 | Badges (Moss is 6.6) |
| Christmas Red on Linen / Warm White | 6.2 / 6.7 | Gift Guide nav link in the header and the phone menu; sale prices (also on Cream, Oat and Photo, all above 4.5) |
| Stone on Warm White (the home Olive band's price pill) | 5.5 | "From" and the crossed-out original price inside the pill |
| Warm White on Olive / Olive Deep | 6.4 / 9.2 | Primary button, active chip |
| On-olive-muted on Olive | 5.1 | Join band small print |
| Warm White / On-olive-muted / Lemon on Olive Night | 11.8 / 9.5 / 8.4 | Sticky banner and navbar text and icons; Lemon is the Gift Guide link and the cart badge fill |
| Sage on Warm White / Cream / Linen / Oat | 3.8 / 3.7 / 3.5 / 3.4 | Icons, field borders, 24px+ text only (never small text) |
| On-olive-line on Olive | 3.4 | Field border on the join band |

Colours changed in the 2026-10 accessibility pass:

| Token / use | Before | After | Ratio before to after |
|---|---|---|---|
| `stone` (muted text) | #6e6852 | #6b6550 | 4.49 to 4.69 on Photo; 4.47 to 4.67 on Lemon Soft |
| `on-olive-line` (field border on Olive) | #a7ae95 | #b4bba3 | 2.93 to 3.40 on Olive |
| `.input` border (all form fields, admin too) | `line-strong` #d9d1bf | `sage` #79816b | 1.37 to 3.67 on Cream |
| `.input::placeholder` | Stone at 80% opacity (#898470) | Stone, full strength | 3.39 to 5.26 on Cream |

Don't fade text with opacity, and don't use Sage for small text. Disabled controls are exempt from
the contrast rules but should still read as disabled.

### Keyboard and screen readers

- A "Skip to content" link is the first Tab stop and jumps to `<main>`.
- The mobile menu, accordions and the Size and Sort menus are buttons with `aria-expanded` and
  `aria-controls`. Escape closes a menu and returns focus to its button. While the mobile menu is
  open the rest of the page is `inert`.
- Product photos use the description saved in the admin; with none (or a filename) they fall back to
  "Product name in Colour, photo 2 of 4" (`src/lib/catalog/alt.ts`). Photos beside text that
  already names them (cards, cart) use `alt=""`. The admin requires a description for every photo.
- Links that open a new tab end with `<NewTabNote />` (screen-reader text "opens in a new tab").
- Status messages use `role="status"`; form errors use `role="alert"` and `aria-describedby`.
- Touch targets are at least 24x24px (44px for buttons, chips and menu items).

What automated checks can't prove (read with a screen reader before launch): the reading order of
the product page, the wording of every link out of context, and the email layouts.
