/**
 * Placeholder lemon mark: a lemon (lemon-300) with a crescent-moon cut-out and one leaf (leaf-500).
 * TODO: swap for /brand/lemon-mark.png (next/image) once the human drops the real file into public/brand/.
 *
 * The crescent is a cream-100 circle laid over the lemon, so the mark assumes a cream-100 or
 * cream-200 background (the brand guide requires that anyway). Decoration only: aria-hidden.
 */
export function LemonMark({ className, size = 32 }: { className?: string; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={className}
    >
      {/* leaf */}
      <path d="M26 11c1-5 5-8 11-8 0 6-4 10-11 8z" fill="#778069" />
      {/* lemon */}
      <path
        d="M4 27c0-9 8-16 19-16 8 0 14 4 15 6 3-1 5 0 6 2-1 2-3 3-5 3 0 9-8 17-20 17C11 39 4 34 4 27z"
        fill="#edcf84"
      />
      {/* moon cut-out: a cream circle, then a lemon circle offset so a crescent of cream remains */}
      <circle cx="30" cy="25" r="10" fill="#f7f3ec" />
      <circle cx="26" cy="23" r="9" fill="#edcf84" />
    </svg>
  );
}
