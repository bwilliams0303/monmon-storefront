/**
 * One CSV cell. A cell that starts with = + - @ (or a tab or carriage return) can run as a formula when
 * the file is opened in Excel or Sheets, so it gets a leading apostrophe. Cells with a comma, quote or
 * line break are quoted.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function signupsToCsv(rows: { email: string; createdAt: Date; source: string | null }[]): string {
  const lines = [
    ["Email", "Signed up (UTC)", "Page"].map(csvCell).join(","),
    ...rows.map((r) => [r.email, r.createdAt.toISOString(), r.source ?? ""].map(csvCell).join(",")),
  ];
  return `${lines.join("\r\n")}\r\n`;
}
