---
name: Mon Mon
colors:
  warm-white: "#fbf8f1"
  cream: "#f7f3ea"
  linen: "#f4eee0"
  oat: "#efeadf"
  photo: "#ece6da"
  olive: "#556037"
  olive-deep: "#3e4730"
  moss: "#49513f"
  sage: "#79816b"
  stone: "#6b6550"
  lemon: "#eed084"
  lemon-soft: "#f4e5c0"
  christmas-red: "#a5282b"
  line: "#e6dfd0"
  line-strong: "#d9d1bf"
  print-mat: "#fdfbf6"
  print-edge: "#e3dccb"
  on-olive: "#fbf8f1"
  on-olive-muted: "#e6dfd0"
  on-olive-line: "#b4bba3"
typography:
  display:
    fontFamily: "Cormorant Garamond, Georgia, serif"
    fontSize: 64px
    fontWeight: 500
    lineHeight: 68px
  headline:
    fontFamily: "Cormorant Garamond, Georgia, serif"
    fontSize: 36px
    fontWeight: 500
    lineHeight: 42px
  body:
    fontFamily: "Jost, system-ui, sans-serif"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 26px
  label:
    fontFamily: "Jost, system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.14em
rounded:
  button: 4px
  pill: 999px
components:
  button-primary:
    backgroundColor: "{colors.olive}"
    textColor: "{colors.warm-white}"
    rounded: "{rounded.button}"
    height: 48px
  button-primary-hover:
    backgroundColor: "{colors.olive-deep}"
  badge:
    backgroundColor: "{colors.lemon-soft}"
    textColor: "{colors.moss}"
    rounded: "{rounded.pill}"
---

# Design System: Mon Mon

## Overview

**Creative North Star: "Everything should look like the logo."** Lots of warm white space, one quiet green, a little lemon. It should feel like a high-end sleepwear house: soft, careful and quietly confident.

This file is a summary for design tools. The sources are the owner's "Mon Mon Style Guide v4" and `docs/brand/USAGE.md`.

**The warm palette is deliberate.** Warm white and Cormorant are the brand, not a default. Don't flag them as generic or replace them unless the owner has asked for a new direction.

### Where the code intentionally differs from the style guide

Keep the code's version. Don't "correct" these back:

| Item | Style guide | Code | Why |
|---|---|---|---|
| Stone | `#6E6852` | `#6b6550` | Needed for AA contrast on Photo and Lemon Soft |
| Header logo | Full logo | Typeset `<Logo />` | `USAGE.md`: don't change or swap it |
| Wordmark spacing | About 0.18em | 0.32em | `USAGE.md`: don't touch `.wordmark` |
| Home page: dark hero | Mostly warm white | The home page opens on a full-width Olive Deep panel, then Olive, Linen and Warm White bands | Owner approved 2026-11-07 ("lights down": night to morning) |
| Home page: big lemon | One small lemon accent | A very large lemon in the hero, cropped by the panel edge | Owner approved 2026-11-07 |
| /details: same dark-to-light bands | Mostly warm white | `/details` opens on Olive Deep (no lemon), then Olive (fabric), Linen (collars) and Warm White (rompers, close) | Owner request 2026-11-07: "similar conventions as the homepage" |
| /details: large display type | 64px display at most | Headline up to 120px, section headings and closing line up to 88px | Same request |
| Photo-print shadow | Flat: no shadows | `.photo-print` (cream mat `#fdfbf6`, edge `#e3dccb`, 14px padding) has one soft paper shadow, `--shadow-print` | Owner approved the Hedgerow photo prints, 2026-11-19. It is the only shadow in the storefront and is for photo prints only |
| Social strip edge fade | No gradients | The "Follow us!" row's viewport has a `mask-image` linear gradient: transparent outside the page's content edge (the left edge of "Follow us!", mirrored on the right), fading to solid over `clamp(40px, 14vw, 240px)` inside it (`.follow-viewport` in globals.css) | A transparency mask so tiles fade in under the heading and out at the same line on the right, not a coloured gradient. Approved exception (owner, 2026-11-19) |
| Home page: large display type | 64px display at most, rarely | Hero headline up to 120px, print names and "In the details" up to 112px; the closing "Our story" heading is a normal 44px | Owner approved 2026-11-07 |

## Colors

One green, one lemon. The rough balance is 80% warm white and cream, 15% green and 5% lemon.

- **Warm White** is the page. It's never stark white and never heavy cream.
- **Linen** separates the footer and the odd band. **Cream** and **Oat** are for quiet panels.
- **Olive** is the brand ink: headings, links, buttons and the join band. **Olive Night** (`#2f3624`) is the one sticky block: the rotating banner and the navbar, with the hero text panel.
- **Moss** is body text. **Stone** is muted text. **Sage** is for icons, field borders and dividers, and for text only at 24px and up.
- **The One Lemon Rule:** lemon appears once per layout, as a small accent fill. It's never text.
- **Christmas Red** (`#a5282b`) is for the temporary "Gift Guide - 15% Off" nav link and for sale prices (the price charged, with the crossed-out original in Stone on its right). It is text on a light surface (Linen 6.2:1, Warm White 6.7:1), never an accent, fill or button colour. On the dark navbar the Gift Guide link is Lemon text instead (it stays Christmas Red inside the light phone menu panel). On the Olive home band the sale price sits in a Warm White pill, because red does not read on Olive. The token stays after the holidays; only the Gift Guide link goes away.

## Typography

**Two fonts, no tricks.** Cormorant Garamond for headings and the wordmark, Jost for everything else.

- Headings are sentence case, Medium weight and never italic.
- Jost is Regular, with 500 only for a word of emphasis.
- Small capitals are only for eyebrows, navigation, badges, tags and footer column titles.

## Elevation

Flat. Depth comes from tonal layers and hairlines. **The No-Shadow Rule:** no drop shadows and no gradients. **One exception:** a photo print (`.photo-print`: a photo on a cream mat with a caption) has a soft paper shadow, `--shadow-print`. Nothing else gets a shadow. The "Follow us!" row also fades its edges with a transparency mask (see the table above).

The welcome popup and the banner have no shadows (owner confirmed 2026-11-07); the popup reads against the dimmed page by its border and the backdrop. The admin orders screens keep their shadows; that is tolerated because /admin is not the storefront.

## Components

Use the classes listed in `docs/brand/USAGE.md`: `.btn-primary`, `.btn-secondary`, `.btn-light`, `.tag`, `.chip`, `.badge`, `.input`, `.card`, `.photo-frame`, `.heading-serif`, `.label-caps`, `.link-caps` and `.nav-caps`.

Motion answers a person's action, such as a hover colour or opening a menu. Respect `prefers-reduced-motion`.

The exceptions are the home photo-print stacks (the three print bands and the story section), which shuffle by themselves about every 4.5 seconds: next slides the front print out to the right and tucks it in at the back, previous pulls the back print out to the left and lands it on top (Web Animations API, transform only; at most five prints drawn). They only run while on screen, pause on hover and focus, have a 44px pause button plus previous and next buttons, answer the arrow keys, swipes and clicks, and do not move at all with reduced motion (the prints reorder at once). And the "Follow us!" row, which drifts left to right (about 50 seconds a loop), pauses on hover, focus and its 44px button, and with reduced motion becomes a row you scroll sideways.

## Layout

- **The Empty Space Rule:** if a layout feels full, take something out.
- The page width is 1280px, with 16px gutters on phones and 32px from `sm` up.
- Sections sit about 96 to 120px apart on desktop and about 64px on phones.
- The homepage order is: rotating banner and navbar, hero (a looping family video with a small, slightly see-through olive-night text panel in the bottom-left corner), one full-width band per print (Olive, then Linen, then Warm White, photo on alternating sides; each has the print name, its one-line description, cut chips, the "From" price and a "Shop <print>" link beside a stack of photo prints that shuffles through the print's photos cut by cut), "Softer, the whole way through." (Linen: the viscose from bamboo / cotton / synthetics comparison beside a tilted photo print, and an "In the details" link), "Our story" (Warm White: a stack of the three story photos beside a short piece of the About story and a "Learn more" link), "Follow us!" (Linen: the Instagram link and a drifting row of the latest posts, shown from four posts up), email sign-up, footer. The print bands come in the order of `PRINT_ORDER` (`src/lib/catalog/shop.ts`) and the price in each band follows the photo on show.
- `/details` ("In the details", linked from the home cards and the footer): Olive Deep opening with the headline, then Olive (viscose from bamboo and its three "feels" lines beside a stack of the fabric photo prints, with the cotton / synthetics comparison table under them and the viscose column highlighted), Linen (collars as a ruled list, beside a stack of collar prints on the opposite side), Warm White (zip rompers beside a stack of romper prints) and a close on Olive Deep with a lemon "Shop Now" pill. Each stack is a `BrandPhotoStack` of its brand photo slot and staggers its first change. `/about` opens on a title band, then the story beside a stack of the three story photos, the mission in big Cormorant on Linen, and ruled pillars. `/help/*` and `/checkout/success` use the `PageTitleBand`. The /details copy is in `src/lib/details-content.ts`.
- The hero is `HolidayHero` (a lemon hanging from a bough, until the end of December). It is compact on purpose (about 520px tall at 1440, no viewport-height minimum); the owner found the first version too big and empty (2026-11-07). Swap it back to `NightHero` with one line in `src/app/page.tsx`.
- **The header is pinned, as one block.** A slim rotating banner and the navbar stay at the top while the page scrolls (`src/components/sticky-top-bars.tsx`), both in dark Olive Night with Warm White text, a faint on-olive hairline under the navbar and no shadow. The banner (`announcement-bar.tsx`, `announcement-rotator.tsx`, messages from `src/lib/announcements.ts`) shows one linked message at a time (Jost 13-14px, sentence case, underline on hover and focus), fades to the next every 5 seconds, pauses on hover, keyboard focus, the pause button or a hidden tab, and has previous, pause and next buttons (44px targets; phones drop previous). With reduced motion it never advances by itself. Its height is that of the tallest message, so nothing jumps. Messages: the Pine & Ornament offer (through 31 Dec 2026, Utah time), free standard shipping, and for signed-out visitors the 10% account offer. The Gift Guide link is Lemon on the dark navbar. Menus that open from the navbar (Help, the phone menu) stay on light panels. On large screens the navbar's logo row is 64px (plus the links row); the banner is 44px.
- **Page frame (Hedgerow, shop pages).** Shop listings (Shop all, each collection) and search open on `PageTitleBand`: an Olive Deep band under the sticky header with the Cormorant title, one-line intro, breadcrumb and item count. Below it everything stays on Warm White (filters, product grid, cards, product page, cart, forms), because clothes and checkout must stay easy to read. On light surfaces the Hedgerow look is type and rules: larger Cormorant product names and section headings, an Olive rule above ruled lists and detail sections, hairline Line rules between rows. Other content pages should reuse the band.
- Image-heavy and text-light: no empty sections, repeated taglines or fake press logos.

## Do's and Don'ts

- **Do** keep 44px touch targets and the 2px Olive focus ring.
- **Do** use real photos with faces cropped out or turned away.
- **Faces are allowed in the owner's own family photos** (the story and About photos and the /details photos of their daughter; owner, 2026-11-19). Stock, product and every other photo crops faces out or turns them away.
- **Brand photos live in `public/photos` as resized WebP** (2400/1200/800 wide, never enlarged, sRGB, no metadata), written by `npm run photos:import` from `scripts/brand-photos.manifest.ts`. A slot in `src/lib/brand-photos.ts` can hold a list of photos (a stack); `<BrandPhoto>` takes an `index`. Product photos are separate: admin uploads.
- **Don't** use italics, script fonts, shadows, gradients or a third font.
- **Don't** put the logo on a busy photo, recolor the lemon or outline it.
- **Don't** fade text with opacity or use Sage for small text.
