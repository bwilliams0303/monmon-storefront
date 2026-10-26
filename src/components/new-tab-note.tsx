/** Goes at the end of a link that opens in a new tab, so screen reader users are told. */
export function NewTabNote() {
  return <span className="sr-only"> (opens in a new tab)</span>;
}
