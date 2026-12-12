export type KenyaStatementInputLine = {
  date: string;
  reference: string;
  description: string;
  amount: number;
};

function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (char !== "\r") field += char;
  }
  if (quoted) throw new Error("The CSV contains an unclosed quoted value.");
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(value => value.trim()));
}

function amount(value: string, line: number): number {
  const cleaned = value.trim().replace(/KSh|KES|,/gi, "").trim();
  const negative = /^\(.*\)$/.test(cleaned);
  const parsed = Number(cleaned.replace(/[()]/g, ""));
  if (!Number.isFinite(parsed) || parsed === 0) throw new Error(`Line ${line}: amount must be a non-zero number.`);
  return Math.round((negative ? -Math.abs(parsed) : parsed) * 100) / 100;
}

/** Accepts Date, Reference, Description and Amount columns; a Balance column is ignored. */
export function parseKenyaBankCsv(text: string): KenyaStatementInputLine[] {
  const rows = csvRows(text.replace(/^\ufeff/, ""));
  const headers = rows[0]?.map(h => h.trim().toLowerCase().replace(/[^a-z]/g, "")) ?? [];
  const at = (name: string) => headers.indexOf(name);
  const dateAt = at("date");
  const descriptionAt = at("description");
  const amountAt = at("amount");
  if (dateAt < 0 || descriptionAt < 0 || amountAt < 0) throw new Error("CSV headers must include Date, Description and Amount. Reference is optional.");
  const referenceAt = at("reference");
  const parsed = rows.slice(1).map((row, index): KenyaStatementInputLine => {
    const line = index + 2;
    const date = row[dateAt]?.trim() ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw new Error(`Line ${line}: use an ISO date such as 2026-12-31.`);
    const description = row[descriptionAt]?.trim() ?? "";
    if (!description) throw new Error(`Line ${line}: description is required.`);
    return { date, reference: referenceAt >= 0 ? row[referenceAt]?.trim() ?? "" : "", description, amount: amount(row[amountAt] ?? "", line) };
  });
  if (parsed.length === 0) throw new Error("The statement has no transaction rows.");
  if (parsed.length > 5000) throw new Error("A statement can contain at most 5,000 lines.");
  return parsed;
}

export function kenyaStatementSummary(opening: number, closing: number, lines: { amount: number; status?: string }[]) {
  const inflow = lines.reduce((sum, line) => sum + Math.max(0, Number(line.amount)), 0);
  const outflow = lines.reduce((sum, line) => sum + Math.min(0, Number(line.amount)), 0);
  const calculatedClosing = Math.round((opening + inflow + outflow) * 100) / 100;
  return {
    inflow,
    outflow,
    calculatedClosing,
    difference: Math.round((closing - calculatedClosing) * 100) / 100,
    reconciled: lines.filter(line => line.status === "reconciled").reduce((sum, line) => sum + Number(line.amount), 0),
    unmatched: lines.filter(line => line.status !== "reconciled").length,
  };
}
