# How to use the brand styles

Source of truth: `README.md` and `tokens.json` in this folder. Tokens live in `src/app/globals.css`.

## Rules

- Cream is the main colour. Everything else is a small accent. No pure white backgrounds, no bright primaries.
- Never put text on `lemon-300` or `leaf-500`, and never use them as text colour. They are decoration only.
- `sage-500` text only at 24px and up. Use `sage-700` for text of any size.
- `line` (the guide's `border`) is for hairlines and dividers, never text.
- `berry-700` and `forest-900` are holiday only. Don't use them now.
- Sentence case everywhere. Capitals only for small labels, and use `.label-caps` for them (don't type capitals by hand).
- `font-display` (Cormorant Garamond) is only for the MON MON wordmark. Headlines and taglines are `font-serif` italic.
- Spacing steps are 8 / 16 / 24 / 48 (`2`, `4`, `6`, `12` in Tailwind). Radius: 0 for cards, `rounded` (4px) for small softening, `rounded-full` for round things.
- Don't change the placeholder logo; the real PNGs go in `public/brand/` (see its README).

## Colour tokens

Use as `bg-*`, `text-*`, `border-*`, `fill-*` etc. The guide's `border` colour is named `line` so `border-line` doesn't clash with Tailwind's `border` utility.

| Class suffix | Hex | Use |
|---|---|---|
| `cream-100` | #f7f3ec | Page, inputs |
| `cream-200` | #f3ede1 | Cards, footer |
| `cream-300` | #eae2d3 | Quiet panels, hover fills |
| `line` | #ddd3c2 | Hairlines, dividers (never text) |
| `ink-900` | #2f3527 | Body text |
| `ink-600` | #55534a | Secondary text, labels |
| `sage-700` | #5f6b4a | Brand headlines, links, buttons, any-size text |
| `sage-500` | #707958 | Text 24px and up only |
| `leaf-500` | #778069 | Decoration only |
| `lemon-300` | #edcf84 | Decoration only |
| `wood-400` | #c49c6c | Props |
| `navy-900` | #1f2a44 | Ink-line illustration, text-safe |
| `forest-900` | #14241a | Holiday only |
| `berry-700` | #7a3a40 | Holiday only |

`--background` / `--foreground` are cream-100 / ink-900; the body already uses them.

```tsx
<section className="bg-cream-200 text-ink-900 border-t border-line">...</section>
```

## Font classes

| Class | Font | Use |
|---|---|---|
| `font-sans` (default) | Karla | Body, prices, sizes, labels |
| `font-serif` | Libre Caslon Text (400, normal and italic) | Headlines, taglines (add `italic`, or use `.heading-serif`) |
| `font-display` | Cormorant Garamond 600 | The MON MON wordmark only |

## Component classes (`@layer components`)

Tailwind utilities override them, so `className="btn-primary w-full"` works.

| Class | What it is |
|---|---|
| `.btn-primary` | Sage-700 fill, cream text, 12px/600/0.2em uppercase label, 4px radius, darker on hover, dimmed when `disabled` or `aria-disabled="true"` |
| `.btn-secondary` | Transparent, 1px sage-700 border and text, same label style |
| `.label-caps` | 12px/600/3px capital label in ink-600 |
| `.heading-serif` | Libre Caslon italic 400 in sage-700, line-height 1.25 (set the size yourself) |
| `.input` | Cream-100 fill, `line` border, ink-900 text, 4px radius, sage-700 focus ring. Also for `textarea` and `select` |
| `.card` | Cream-200, square corners, `line` hairline, 24px padding |

```tsx
<div className="card">
  <p className="label-caps">New</p>
  <h2 className="heading-serif text-3xl">Blossom pajama set</h2>
  <label className="label-caps" htmlFor="email">Email</label>
  <input id="email" className="input" type="email" />
  <button className="btn-primary" type="submit">Add to cart</button>
  <a className="btn-secondary" href="/collections/all">Keep shopping</a>
</div>
```

## Components

- `src/components/brand/logo.tsx`: `<Logo />`, lemon mark plus the MON MON wordmark (placeholder SVG until the real PNG is added).
- `src/components/brand/lemon-mark.tsx`: `<LemonMark size={32} />`, decorative (`aria-hidden`).

## Focus

Keyboard focus is a 2px sage-700 outline everywhere (set in `globals.css`). Don't remove it; if you override the colour, keep it clearly visible on cream.
