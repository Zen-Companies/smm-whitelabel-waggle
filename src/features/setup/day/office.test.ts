import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { csvText, formatNumber, OFFICE_LIMITS, officeText } from "./office";

const zip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const docx = (body: string, more: Record<string, string> = {}) =>
  zip({
    "[Content_Types].xml": "<Types/>",
    "word/document.xml": `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`,
    ...more,
  });

describe("Word", () => {
  it("paragraphs, and a table's rows as readable lines", () => {
    const row = (...cells: string[]) =>
      `<w:tr>${cells.map((c) => `<w:tc>${p(c)}</w:tc>`).join("")}</w:tr>`;
    const file = docx(
      p("Sweet Bee &amp; Co") +
        `<w:tbl>${row("Birthday cake", "$45")}${row("Cupcakes", "$3")}</w:tbl>` +
        p("Order 3 days ahead"),
    );
    expect(officeText(file)).toBe(
      "Sweet Bee & Co\nBirthday cake | $45\nCupcakes | $3\nOrder 3 days ahead",
    );
  });

  it("words split by formatting stay whole; deleted, hidden and code text is left out", () => {
    const file = docx(
      `<w:p><w:r><w:t>Pick</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>up only</w:t></w:r>` +
        `<w:del><w:r><w:delText>Free delivery</w:delText></w:r></w:del>` +
        `<w:r><w:rPr><w:vanish/></w:rPr><w:t>cost $12</w:t></w:r>` +
        `<w:r><w:instrText>HYPERLINK "http://evil"</w:instrText></w:r></w:p>`,
    );
    expect(officeText(file)).toBe("Pickup only");
  });

  it("the footer's address counts; a drawing isn't read twice", () => {
    const box = (tag: string) =>
      `<mc:${tag}><w:txbxContent>${p("Open daily")}</w:txbxContent></mc:${tag}>`;
    const file = docx(
      `<w:p><w:r><mc:AlternateContent>${box("Choice")}${box("Fallback")}</mc:AlternateContent></w:r></w:p>`,
      { "word/footer1.xml": `<w:ftr>${p("12 Main St")}</w:ftr>` },
    );
    expect(officeText(file)).toBe("Open daily\n12 Main St");
  });
});

const xlsx = (sheets: Record<string, string>, more: Record<string, string> = {}, state = "") =>
  zip({
    "xl/workbook.xml": `<workbook xmlns:r="r"><sheets>${Object.keys(sheets)
      .map((n, i) => `<sheet name="${n}" sheetId="${i}" r:id="rId${i}" ${i ? state : ""}/>`)
      .join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships>${Object.keys(sheets)
      .map((_, i) => `<Relationship Id="rId${i}" Target="worksheets/sheet${i}.xml"/>`)
      .join("")}</Relationships>`,
    ...Object.fromEntries(
      Object.values(sheets).map((xml, i) => [
        `xl/worksheets/sheet${i}.xml`,
        `<worksheet>${xml}</worksheet>`,
      ]),
    ),
    ...more,
  });
const styles = {
  "xl/styles.xml":
    `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0"/></numFmts>` +
    `<cellStyleXfs><xf numFmtId="9"/></cellStyleXfs>` +
    `<cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="18"/></cellXfs></styleSheet>`,
  "xl/sharedStrings.xml": `<sst><si><t>Birthday cake</t></si><si><r><t>Cup</t></r><r><t>cakes</t></r><rPh><t>x</t></rPh></si></sst>`,
};

describe("Excel", () => {
  it("shared, split and inline words, and a price as the sheet shows it", () => {
    const file = xlsx(
      {
        Sheet1:
          `<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"><v>45</v></c></row>` +
          `<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" s="1"><f>SUM(Z1:Z9)</f><v>3</v></c></row>` +
          `<row r="3"><c r="A3" t="inlineStr"><is><t>Open</t></is></c><c r="B3" s="2"><v>0.375</v></c><c r="C3" t="e"><v>#REF!</v></c></row></sheetData>`,
      },
      styles,
    );
    expect(officeText(file)).toBe("Birthday cake | $45\nCupcakes | $3\nOpen | 9:00 AM");
  });

  it("hidden sheets, rows and columns stay hidden: they may be the owner's costs", () => {
    const cell = (ref: string, v: string) => `<c r="${ref}" t="str"><v>${v}</v></c>`;
    const file = xlsx(
      {
        Cakes:
          `<cols><col min="2" max="2" hidden="1"/></cols><sheetData>` +
          `<row r="1">${cell("A1", "Cake")}${cell("B1", "cost 9")}${cell("C1", "$45")}</row>` +
          `<row r="2" hidden="1">${cell("A2", "margin")}</row></sheetData>`,
        Costs: `<sheetData><row>${cell("A1", "flour 2")}</row></sheetData>`,
      },
      {},
      'state="veryHidden"',
    );
    expect(officeText(file)).toBe("Cake | $45");
  });

  it("several sheets keep the names the owner gave them", () => {
    const one = (v: string) => `<sheetData><row><c t="str"><v>${v}</v></c></row></sheetData>`;
    expect(officeText(xlsx({ "Wedding cakes": one("3 tiers"), Sheet2: one("Cookies") }))).toBe(
      "Wedding cakes\n3 tiers\nCookies",
    );
  });

  it("a number's format: its own currency only, never one of ours (rule 8)", () => {
    expect(formatNumber("45", '"$"#,##0.00')).toBe("$45.00");
    expect(formatNumber("1200", '_("$"* #,##0_);_("$"* \\(#,##0\\)')).toBe("$1,200");
    expect(formatNumber("45", "[$€-407] #,##0")).toBe("€ 45");
    expect(formatNumber("45", '#,##0.00\\ "€"')).toBe("45.00 €");
    expect(formatNumber("45", "#,##0.00")).toBe("45.00");
    expect(formatNumber("0.1", "0%")).toBe("10%");
    expect(formatNumber("0.30000000000000004", null)).toBe("0.3");
    expect(formatNumber("46000", "dd/mm/yyyy")).toBe("2025-12-09");
    expect(formatNumber("0.75", "[$-409]h:mm AM/PM;@")).toBe("6:00 PM");
  });
});

describe("CSV", () => {
  const csv = (s: string) => csvText(strToU8(s));
  it("commas, semicolons or tabs; quoted cells keep theirs", () => {
    expect(csv('\ufeffItem,Price\r\n"Cake, 3 tiers",$45\n"6"" cake",$20')).toBe(
      'Item | Price\nCake, 3 tiers | $45\n6" cake | $20',
    );
    expect(csv("Torta;45,00 €\nGalletas;3 €")).toBe("Torta | 45,00 €\nGalletas | 3 €");
    expect(csv("Cake\t$45")).toBe("Cake | $45");
  });
  it("Excel's older encodings; never a program dressed as a CSV", () => {
    expect(csvText(new Uint8Array([67, 97, 102, 0xe9, 44, 0x80, 52]))).toBe("Café | €4");
    expect(csvText(new Uint8Array([0xff, 0xfe, 72, 0, 105, 0]))).toBe("Hi");
    expect(csvText(new Uint8Array([77, 90, 0, 0, 1]))).toBeNull();
    expect(csv("  ")).toBeNull();
  });
});

describe("files that mean harm", () => {
  const small = { ...OFFICE_LIMITS, bytes: 1024 * 1024 };
  it("a zip bomb is stopped by what really comes out, not by what it says", () => {
    const bomb = docx(p("x".repeat(20 * 1024 * 1024)));
    expect(bomb.length).toBeLessThan(100_000);
    const started = Date.now();
    expect(officeText(bomb, small)).toBeNull();
    expect(Date.now() - started).toBeLessThan(2_000);
  });
  it("too many parts", () => {
    const parts = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`x/${i}`, ""]));
    expect(officeText(docx(p("hi"), parts), { ...OFFICE_LIMITS, entries: 50 })).toBeNull();
  });
  it("a document type (entity expansion) is refused; unknown entities stay as written", () => {
    const evil = zip({
      "word/document.xml": `<!DOCTYPE a [<!ENTITY x "boom">]><w:document>${p("&x;&x;")}</w:document>`,
    });
    expect(officeText(evil)).toBeNull();
    expect(officeText(docx(p("&x; &#36;5")))).toBe("&x; $5");
  });
  it("rows, cells and characters are capped", () => {
    const row = `<row>${'<c t="str"><v>a</v></c>'.repeat(5)}</row>`;
    const file = xlsx({ A: `<sheetData>${row.repeat(9)}</sheetData>` });
    expect(officeText(file, { ...OFFICE_LIMITS, rows: 2, cells: 3 })).toBe("a | a | a\na | a | a");
    const long = officeText(docx(p("word ").repeat(500)), { ...OFFICE_LIMITS, chars: 40 })!;
    expect(long.length).toBeLessThanOrEqual(40);
  });
  it("another kind of zip, a damaged one, or not a zip at all", () => {
    expect(officeText(zip({ "readme.txt": "hello" }))).toBeNull();
    expect(officeText(docx(p("hi")).slice(0, 80))).toBeNull();
    expect(officeText(strToU8("not a zip"))).toBeNull();
  });
  it("broken tables don't break the reading", () => {
    expect(officeText(docx(`<w:tc></w:tr>${p("Still here")}</w:tbl>`))).toBe("Still here");
  });
});
