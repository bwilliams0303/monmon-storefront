/** Escapes \, % and _ so text typed into a search box is matched literally by LIKE / ILIKE. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}
