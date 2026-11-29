type CsvValue = string | number | null;

export function csvRow(values: readonly CsvValue[]): string {
  return values.map((value) => {
    if (typeof value === "number") return String(value);
    if (value === null) return "";
    // Spreadsheet apps may interpret formula prefixes even when fields are quoted.
    const literal = /^(?:[\t\r\n]|[\s\uFEFF]*[=+\-@＝＋－＠])/u.test(value) ? "'" + value : value;
    return '"' + literal.replaceAll('"', '""') + '"';
  }).join(",") + "\r\n";
}
