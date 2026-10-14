# How to use the brand styles

Source of truth: `README.md` and `tokens.json` in this folder. Tokens live in `src/app/globals.css`.

## Rules

- Lots of empty space. If a layout feels full, take something out.
- Cream is the main colour (about 80%, with Oat). Green is about 15%, Lemon about 5%.
- Text and marks are Olive or Moss. Stone is for muted text (captions, prices).
- Sage is for icons and dividers, and for text only at 24px and up.
- Lemon appears **once per layout** as a small accent fill. Never as text. The footer's lemon mark is the site chrome's only lemon, so a page can have one Lemon accent of its own (e.g. the hero).
- On Lemon Soft, use Moss text (Stone is just under AA contrast there).
- No italics, no script, no shadows, no gradients. Square corners.
- Sentence case everywhere. Capitals only for small labels (NEW, sizes) with `.label-caps`, and sparingly. Buttons and navigation are sentence case.
- The full logo goes only on Cream. Small spots use the lemon alone. Never recolor it or put it on a photo without a cream panel behind it.

## Colour tokens

Use as `bg-*`, `text-*`, `border-*` etc.

| Class suffix | Hex | Use |
|---|---|---|
| `cream` | #f7f3ea | Page, inputs |
| `oat` | #efeadf | Quiet panels, cards, footer, mobile menu |
| `olive` | #556037 | Wordmark, headings, buttons, links |
| `moss` | #49513f | Body text, small print |
| `sage` | #79816b | Icons, dividers; text 24px and up only |
| `stone` | #6e6852 | Captions, prices |
| `lemon` | #eed084 | One small accent fill per layout, never text |
| `lemon-soft` | #f4e5c0 | Sale tags, notices (Moss text) |
| `line` | Sage 30% into Cream | Hairlines (never text) |

The first brand pass's names (`cream-100`, `cream-200`, `cream-300`, `ink-900`, `ink-600`, `sage-700`, `sage-500`, `leaf-500`, `lemon-300`) still work and point at the new colours. Prefer the new names in new code.

## Type

| Class | Font | Size |
|---|---|---|
| `font-sans` (default) | Jost 400 | |
| `font-display` (also `font-serif`) | Cormorant Garamond 500 / 600 | |
| `text-display` | | 64/68 (use `text-[44px]` or `text-h1` on phones) |
| `text-h1` | | 48/54 (36 on phones: `text-h2 sm:text-h1`) |
| `text-h2` / `text-h3` / `text-h4` | | 36/42, 28/34, 22/28 |
| `text-lead` / `text-body` / `text-small` / `text-label` | | 18/30, 16/26, 14/22, 12/16 |

## Component classes (`@layer components`)

Tailwind utilities override them, so `className="btn-primary w-full"` works.

| Class | What it is |
|---|---|
| `.heading-serif` | Cormorant Garamond 500, Olive, line-height 1.15 (set the size with `text-h*`) |
| `.wordmark` | Cormorant 600 capitals, 0.32em tracking, Olive |
| `.label-caps` | Jost 12px capitals, 0.16em tracking, Stone |
| `.btn-primary` | Olive fill, Cream text, Jost 15px sentence case, square, Moss on hover |
| `.btn-secondary` | Transparent, Olive hairline and text, Oat on hover |
| `.input` | Cream fill, `line` border, Olive focus ring. Also `textarea` and `select` |
| `.card` | Oat, `line` hairline, square, 24px padding |
| `.photo-frame` | Oat placeholder for a photo. Set the shape with `aspect-*`; a child `<img>` fills it |

```tsx
<div className="card">
  <p className="label-caps">New</p>
  <h2 className="heading-serif text-h3">Blossom pajama set</h2>
  <div className="photo-frame aspect-[4/5]" />
  <button className="btn-primary" type="submit">Add to cart</button>
</div>
```

## Components

- `src/components/brand/logo.tsx`: `<Logo />` is the header wordmark with its short seam line; `<FullLogo />` is the stacked logo PNG (Cream only).
- `src/components/brand/lemon-mark.tsx`: `<LemonMark size={32} />`, the lemon alone, decorative.
- Header shop links live in `src/lib/nav.ts`.

## Focus

Keyboard focus is a 2px Olive outline everywhere (set in `globals.css`). Don't remove it.
