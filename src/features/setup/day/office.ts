import { Unzip, UnzipInflate } from "fflate";

// Your day with Waggle, part 2 (17 Dec): the words in a Word (.docx), Excel (.xlsx) or CSV file. A
// small reader of our own on top of a zip library, because only text is wanted and the files are
// untrusted: every size is capped while unzipping (what the file says about itself isn't believed),
// only the few parts that hold text are opened, a document type or entity definition is refused,
// and macros, formulas, links to other files and embedded objects are never looked at. Hidden
// sheets, rows, columns and text stay hidden: they may be the owner's costs. Pure: no I/O.

export const OFFICE_LIMITS = {
  /** All the opened parts together, unzipped. */
  bytes: 30 * 1024 * 1024,
  entries: 2_000,
  sheets: 10,
  rows: 2_000,
  cells: 40,
  /** What one reading call takes (reader.ts). */
  chars: 30_000,
} as const;
type Limits = { [K in keyof typeof OFFICE_LIMITS]: number };

/** Small pushes: a zip bomb is stopped after a few of them, before its size is in memory. */
const CHUNK = 16 * 1024;

const WANTED =
  /^(?:word\/(?:document|header|footer)\d*\.xml|xl\/(?:workbook|sharedStrings|styles)\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/worksheets\/[^/]+\.xml)$/;

class TooMuch extends Error {}

function unzipParts(bytes: Uint8Array, limits: Limits): Map<string, string> {
  const chunks = new Map<string, Uint8Array[]>();
  let entries = 0;
  let total = 0;
  const zip = new Unzip((file) => {
    entries += 1;
    if (entries > limits.entries) throw new TooMuch("entries");
    if (!WANTED.test(file.name) || chunks.has(file.name)) return;
    const got: Uint8Array[] = [];
    chunks.set(file.name, got);
    file.ondata = (err, data) => {
      if (err) throw err;
      total += data.length;
      if (total > limits.bytes) throw new TooMuch("bytes");
      got.push(data.slice());
    };
    file.start();
  });
  zip.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += CHUNK) {
    zip.push(bytes.subarray(i, i + CHUNK), i + CHUNK >= bytes.length);
  }
  const parts = new Map<string, string>();
  for (const [name, got] of chunks) {
    const decoder = new TextDecoder("utf-8");
    parts.set(
      name,
      got.map((c) => decoder.decode(c, { stream: true })).join("") + decoder.decode(),
    );
  }
  return parts;
}

// --- XML, only as much as these files use -------------------------------------------------------------

type Token =
  | { type: "open" | "close"; name: string; attrs: string; empty: boolean }
  | { type: "text"; text: string };

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** The five built-in names and character numbers. Anything else stays as it's written. */
const decode = (s: string) =>
  s.includes("&")
    ? s.replace(
        /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos));/gi,
        (all, dec, hex, name) => {
          if (name) return NAMED[(name as string).toLowerCase()]!;
          const code = dec ? Number(dec) : parseInt(hex as string, 16);
          return code > 31 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : code === 10
              ? "\n"
              : " ";
        },
      )
    : s;

/** Walks the tags and text once, in order. Never expands entities; a DOCTYPE is refused. */
function* tokens(xml: string): Generator<Token> {
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    if (lt < 0) return;
    if (lt > i) yield { type: "text", text: decode(xml.slice(i, lt)) };
    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt + 4);
      if (end < 0) return;
      i = end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt + 9);
      if (end < 0) return;
      yield { type: "text", text: xml.slice(lt + 9, end) };
      i = end + 3;
      continue;
    }
    if (xml.startsWith("<!", lt)) throw new Error("office: a document type isn't allowed");
    const gt = xml.indexOf(">", lt);
    if (gt < 0) return;
    i = gt + 1;
    if (xml[lt + 1] === "?") continue;
    const closing = xml[lt + 1] === "/";
    const empty = xml[gt - 1] === "/";
    const inner = xml.slice(lt + (closing ? 2 : 1), empty ? gt - 1 : gt);
    const space = inner.search(/\s/);
    yield {
      type: closing ? "close" : "open",
      name: (space < 0 ? inner : inner.slice(0, space)).replace(/^.*:/, ""),
      attrs: space < 0 ? "" : inner.slice(space),
      empty,
    };
  }
}

const attr = (attrs: string, name: string): string | null => {
  const m = new RegExp(`(?:^|[\\s:])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? decode(m[1] ?? m[2] ?? "") : null;
};
const on = (v: string | null) => v !== null && !/^(?:0|false|off)$/i.test(v);

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** A table's row as one line: "Birthday cake | $45". */
const rowLine = (cells: readonly string[]) => cells.map(flat).filter(Boolean).join(" | ");
const tidy = (s: string, max: number) =>
  s
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim()
    .slice(0, max);

// --- Word ------------------------------------------------------------------------------------------------

function wordText(xml: string, max: number): string {
  // The page, then each open table cell: what's being written goes to the last one.
  const out: string[] = [""];
  const rows: string[][] = [];
  const runs: { text: string; hidden: boolean }[] = [];
  let inText = false;
  let skip = 0;
  let written = 0;
  const write = (s: string) => {
    out[out.length - 1] += s;
    written += s.length;
  };
  for (const t of tokens(xml)) {
    if (written > max) break;
    if (t.type === "text") {
      if (inText && !skip) runs.at(-1)!.text += t.text;
      continue;
    }
    // The same drawing again, for old versions of Word.
    if (t.name === "Fallback" && !t.empty) {
      skip += t.type === "open" ? 1 : -1;
      continue;
    }
    if (skip) continue;
    if (t.type === "open") {
      if (t.name === "r" && !t.empty) runs.push({ text: "", hidden: false });
      else if (t.name === "t") inText = !t.empty && runs.length > 0;
      else if (t.name === "vanish" && runs.length) {
        const val = attr(t.attrs, "val");
        runs.at(-1)!.hidden = val === null || on(val);
      } else if (t.name === "tab" && runs.length) runs.at(-1)!.text += " ";
      else if ((t.name === "br" || t.name === "cr") && runs.length) runs.at(-1)!.text += "\n";
      else if (t.name === "tr" && !t.empty) rows.push([]);
      else if (t.name === "tc" && !t.empty) out.push("");
      else if (t.name === "p" && t.empty) write("\n");
    } else if (t.name === "t") inText = false;
    else if (t.name === "r") {
      const run = runs.pop();
      if (run && !run.hidden) write(run.text);
    } else if (t.name === "p") write("\n");
    else if (t.name === "tc" && out.length > 1) {
      const cell = out.pop()!;
      rows.at(-1)?.push(cell);
    } else if (t.name === "tr") {
      const line = rowLine(rows.pop() ?? []);
      if (line) write(`${line}\n`);
    }
  }
  // Cut off inside a table: what was read of it still counts.
  while (out.length > 1) out[out.length - 2] += `${out.pop()!}\n`;
  return tidy(out[0]!, max);
}

// --- Excel -----------------------------------------------------------------------------------------------

/** Excel's own formats that have no definition in the file. Its currency ones never say which. */
const BUILT_IN: Record<number, string> = {
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  7: "#,##0.00",
  8: "#,##0.00",
  9: "0%",
  10: "0.00%",
  14: "yyyy-mm-dd",
  15: "yyyy-mm-dd",
  16: "yyyy-mm-dd",
  17: "yyyy-mm-dd",
  18: "h:mm",
  19: "h:mm",
  20: "h:mm",
  21: "h:mm",
  22: "yyyy-mm-dd h:mm",
  37: "#,##0",
  38: "#,##0",
  39: "#,##0.00",
  40: "#,##0.00",
  43: "#,##0.00",
  44: "#,##0.00",
  45: "h:mm",
  46: "h:mm",
};

/**
 * A number the way the sheet shows it: 45 as "$45" when its format says so, a time as "9:00 AM". A
 * format that names no currency adds none (rule 8).
 */
export function formatNumber(raw: string, code: string | null): string {
  const n = Number(raw);
  if (!raw.trim() || !Number.isFinite(n)) return raw;
  const plain = String(Number(n.toPrecision(12)));
  if (!code || /^general$/i.test(code)) return plain;
  const literals: string[] = [];
  const mark = (s: string) => `\u0001${literals.push(s) - 1}\u0002`;
  const shape = code
    .split(";")[0]!
    .replace(/"([^"]*)"/g, (_, s: string) => mark(s))
    .replace(/\[\$([^\]-]*)(?:-[^\]]*)?\]/g, (_, s: string) => mark(s))
    .replace(/\[[^\]]*\]/g, "")
    .replace(/[_*]./g, "")
    .replace(/\\(.)/g, (_, s: string) => mark(s))
    .replace(/\p{Sc}/gu, (s) => mark(s));
  const bare = shape.replace(/\u0001\d+\u0002/g, "");
  if (/[ydhs]/i.test(bare)) {
    const out: string[] = [];
    if (/[yd]/i.test(bare) && n >= 1 && n < 2_958_466) {
      out.push(
        new Date(Math.round((Math.floor(n) - 25_569) * 86_400_000)).toISOString().slice(0, 10),
      );
    }
    if (/h/i.test(bare)) {
      const minutes = Math.round((n - Math.floor(n)) * 1440) % 1440;
      const h = Math.floor(minutes / 60);
      out.push(`${h % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`);
    }
    return out.join(" ") || plain;
  }
  const digits = /[0#?][0#?,. ]*/.exec(bare)?.[0] ?? "";
  if (!digits) return plain;
  const places = Math.min(6, (/\.([0#?]+)/.exec(digits)?.[1] ?? "").length);
  const percent = bare.includes("%");
  const number = (percent ? n * 100 : n).toLocaleString("en-US", {
    useGrouping: digits.includes(","),
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  });
  const at = shape.search(/[0#?](?![^\u0001]*\u0002)/);
  const words = (s: string) =>
    s.replace(/\u0001(\d+)\u0002/g, (_, i: string) => literals[Number(i)]!).slice(0, 20);
  const keep = (s: string) => (words(s).match(/[\p{Sc}\p{L}\s./-]+/gu) ?? []).join("");
  const before = keep(shape.slice(0, Math.max(0, at)).replace(/[^\u0001\u0002\d ]/g, ""));
  const tail = shape.slice(Math.max(0, at)).match(/[ \u0001][^]*$/)?.[0] ?? "";
  const after = keep(tail.replace(/[#?%,.]/g, ""));
  return flat(`${before}${number}${percent ? "%" : ""}${after}`);
}

function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  let text = "";
  let inText = false;
  let sound = false; // Phonetic hints beside Japanese text.
  for (const t of tokens(xml)) {
    if (t.type === "text") {
      if (inText && !sound) text += t.text;
    } else if (t.name === "t") inText = t.type === "open" && !t.empty;
    else if (t.name === "rPh") sound = t.type === "open" && !t.empty;
    else if (t.name === "si") {
      if (t.type === "open") text = "";
      if (t.type === "close" || t.empty) out.push(text);
    }
  }
  return out;
}

/** The format code of each cell style, by its number. */
function cellFormats(xml: string): (string | null)[] {
  const own = new Map<number, string>();
  const out: (string | null)[] = [];
  let inCells = false;
  for (const t of tokens(xml)) {
    if (t.type === "text") continue;
    if (t.name === "numFmt" && t.type === "open") {
      own.set(Number(attr(t.attrs, "numFmtId")), attr(t.attrs, "formatCode") ?? "");
    } else if (t.name === "cellXfs") inCells = t.type === "open" && !t.empty;
    else if (t.name === "xf" && t.type === "open" && inCells) {
      const id = Number(attr(t.attrs, "numFmtId") ?? 0);
      out.push(own.get(id) ?? BUILT_IN[id] ?? null);
    }
  }
  return out;
}

const columnOf = (ref: string | null) =>
  [...(/^[A-Z]{1,3}/.exec(ref ?? "")?.[0] ?? "")].reduce(
    (n, c) => n * 26 + c.charCodeAt(0) - 64,
    0,
  );

function sheetRows(
  xml: string,
  book: { strings: string[]; formats: (string | null)[] },
  limits: { rows: number; cells: number },
): string[] {
  const lines: string[] = [];
  const hidden: [number, number][] = [];
  let cells: string[] = [];
  let hideRow = false;
  let cell: { type: string; style: number; column: number; value: string } | null = null;
  let inValue = false;
  for (const t of tokens(xml)) {
    if (t.type === "text") {
      if (inValue && cell) cell.value += t.text;
      continue;
    }
    if (t.name === "col" && t.type === "open") {
      if (on(attr(t.attrs, "hidden"))) {
        hidden.push([Number(attr(t.attrs, "min")), Number(attr(t.attrs, "max"))]);
      }
    } else if (t.name === "row") {
      if (t.type === "open") {
        cells = [];
        hideRow = on(attr(t.attrs, "hidden"));
      } else {
        const line = hideRow ? "" : rowLine(cells);
        if (line) lines.push(line);
        if (lines.length >= limits.rows) break;
      }
    } else if (t.name === "c") {
      if (t.type === "open" && !t.empty) {
        cell = {
          type: attr(t.attrs, "t") ?? "n",
          style: Number(attr(t.attrs, "s") ?? -1),
          column: columnOf(attr(t.attrs, "r")),
          value: "",
        };
      } else if (cell) {
        const { type, style, column, value } = cell;
        cell = null;
        if (cells.length >= limits.cells || hidden.some(([a, b]) => column >= a && column <= b)) {
          continue;
        }
        // A formula's last result is its value; its code is never read. Errors say nothing.
        if (type === "s") cells.push(book.strings[Number(value)] ?? "");
        else if (type === "n") cells.push(formatNumber(value, book.formats[style] ?? null));
        else if (type === "str" || type === "inlineStr" || type === "d") cells.push(value);
      }
    } else if (t.name === "v" || t.name === "t") inValue = t.type === "open" && !t.empty;
  }
  return lines;
}

function excelText(parts: Map<string, string>, limits: Limits): string {
  const where = new Map<string, string>();
  for (const t of tokens(parts.get("xl/_rels/workbook.xml.rels") ?? "")) {
    if (t.type !== "open" || t.name !== "Relationship") continue;
    if (/^external$/i.test(attr(t.attrs, "TargetMode") ?? "")) continue;
    const target = attr(t.attrs, "Target") ?? "";
    where.set(
      attr(t.attrs, "Id") ?? "",
      target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`,
    );
  }
  const sheets: { name: string; part: string }[] = [];
  for (const t of tokens(parts.get("xl/workbook.xml") ?? "")) {
    if (t.type !== "open" || t.name !== "sheet" || sheets.length >= limits.sheets) continue;
    if (/^(?:very)?hidden$/i.test(attr(t.attrs, "state") ?? "")) continue;
    const part = where.get(/[\s]\w+:id\s*=\s*["']([^"']*)/.exec(t.attrs)?.[1] ?? "");
    if (part && parts.has(part)) sheets.push({ name: flat(attr(t.attrs, "name") ?? ""), part });
  }
  const book = {
    strings: sharedStrings(parts.get("xl/sharedStrings.xml") ?? ""),
    formats: cellFormats(parts.get("xl/styles.xml") ?? ""),
  };
  const out: string[] = [];
  let left = limits.rows;
  for (const s of sheets) {
    if (left <= 0) break;
    const lines = sheetRows(parts.get(s.part)!, book, { rows: left, cells: limits.cells });
    left -= lines.length;
    if (!lines.length) continue;
    // A sheet the owner named says what its rows are ("Wedding cakes").
    if (sheets.length > 1 && s.name && !/^sheet\s*\d*$/i.test(s.name)) out.push(s.name);
    out.push(...lines);
  }
  return out.join("\n").slice(0, limits.chars);
}

// --- CSV ---------------------------------------------------------------------------------------------------

/** Windows' own letters for 0x80 to 0x9f ("€" is 0x80): not every runtime's decoder knows them. */
const WINDOWS =
  "\u20ac\ufffd\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\ufffd\u017d\ufffd\ufffd\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\ufffd\u017e\u0178";

function decodeText(bytes: Uint8Array): string | null {
  const [a, b] = bytes;
  if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (a === 0xfe && b === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  if (bytes.includes(0)) return null; // Not text.
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Excel's usual "CSV".
    return new TextDecoder("latin1")
      .decode(bytes)
      .replace(/[\u0080-\u009f]/g, (c) => WINDOWS[c.charCodeAt(0) - 0x80]!);
  }
}

export function csvText(bytes: Uint8Array, limits: Limits = OFFICE_LIMITS): string | null {
  const text = decodeText(bytes)?.replace(/^\ufeff/, "");
  if (!text?.trim()) return null;
  // What splits every one of the first lines: in "45,00 €" the comma is part of a price.
  const head = text
    .slice(0, 4_000)
    .replace(/"[^"]*"/g, "")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .slice(0, 5);
  const count = (c: string) => Math.min(...head.map((l) => l.split(c).length));
  const comma = ["\t", ";", ","].sort((x, y) => count(y) - count(x))[0]!;
  const lines: string[] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let size = 0;
  const endRow = () => {
    row.push(cell);
    cell = "";
    const line = rowLine(row.slice(0, limits.cells));
    row = [];
    if (line) {
      lines.push(line);
      size += line.length + 1;
    }
  };
  for (let i = 0; i < text.length && lines.length < limits.rows && size < limits.chars; i += 1) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      cell = "";
      quoted = true;
    } else if (c === comma) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") endRow();
    else cell += c;
  }
  if (cell || row.length) endRow();
  return lines.join("\n").slice(0, limits.chars) || null;
}

/** The words in a .docx or .xlsx, or null: nothing to read, or a file that isn't what it says. */
export function officeText(bytes: Uint8Array, limits: Limits = OFFICE_LIMITS): string | null {
  try {
    const parts = unzipParts(bytes, limits);
    if (parts.has("xl/workbook.xml")) return excelText(parts, limits) || null;
    const named = (kind: string) =>
      [...parts].filter(([name]) => name.startsWith(`word/${kind}`)).map(([, xml]) => xml);
    // The page first; a header or footer often has the address and the phone number.
    const text = [...named("document"), ...named("header"), ...named("footer")]
      .map((xml) => wordText(xml, limits.chars))
      .filter(Boolean)
      .join("\n");
    return text.slice(0, limits.chars) || null;
  } catch {
    // Damaged, too big once open, or something else inside. Nothing of it is logged.
    return null;
  }
}
