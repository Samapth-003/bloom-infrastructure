// The same pure function runs in Node and the integrated Bloom dashboard.
(function () {
  "use strict";
  const metadata = {
    id: "22",
    name: "Excel/API Integration",
    title: "Excel & API",
    repository: "bloom-excel-api-integration",
    dependencies: [],
    inputs: ["records"],
    description:
      "Turn a Bloom API view into rows for JSON or an Excel workbook. Text is stored as inline strings. Nested fields become JSON. The export uses the selected data only.",
  };
  function requireValue(ok, message) {
    if (!ok) throw new TypeError(message);
  }
  function rows(value, label) {
    requireValue(
      Array.isArray(value) &&
        value.every((x) => x && typeof x === "object" && !Array.isArray(x)),
      label + " must be an array of records",
    );
    return value;
  }
  function number(x, label, min = -Infinity) {
    requireValue(Number.isFinite(x) && x >= min, "Invalid " + label);
    return x;
  }

  function run(data) {
    requireValue(
      data && typeof data === "object" && !Array.isArray(data),
      "Expected an input object",
    );
    const records = rows(data.records, "records").map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([k, v]) => [
          k,
          v != null && typeof v === "object" ? JSON.stringify(v) : v,
        ]),
      ),
    );
    const columns = [...new Set(records.flatMap((r) => Object.keys(r)))];
    requireValue(
      columns.length <= 16384 && records.length <= 1048575,
      "Excel worksheet limits exceeded",
    );
    return {
      summary: { rows: records.length, columns: columns.length },
      records,
      columns,
    };
  }
  // ZIP store mode. All parts have fixed relative paths and a deterministic date.
  function zip(parts) {
    const out = [],
      central = [],
      enc = new TextEncoder();
    const u16 = (n) => Uint8Array.of(n, n >>> 8);
    const u32 = (n) => Uint8Array.of(n, n >>> 8, n >>> 16, n >>> 24);
    let offset = 0;
    const table = Array.from({ length: 256 }, (_, i) => {
      let c = i;
      for (let j = 0; j < 8; j++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
      return c;
    });
    for (const [path, xml] of Object.entries(parts)) {
      const name = enc.encode(path),
        bytes = enc.encode(xml);
      let crc = -1;
      for (const v of bytes) crc = (crc >>> 8) ^ table[(crc ^ v) & 255];
      const attrs = [
        u16(20),
        u16(0),
        u16(0),
        u16(0),
        u16(33),
        u32(~crc),
        u32(bytes.length),
        u32(bytes.length),
        u16(name.length),
        u16(0),
      ];
      out.push(u32(0x04034b50), ...attrs, name, bytes);
      central.push(
        u32(0x02014b50),
        u16(20),
        ...attrs,
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(offset),
        name,
      );
      offset += 30 + name.length + bytes.length;
    }
    const n = Object.keys(parts).length,
      size = central.reduce((s, c) => s + c.length, 0);
    requireValue(offset + size < 2 ** 31, "Reduce workbook size");
    out.push(
      ...central,
      u32(0x06054b50),
      u16(0),
      u16(0),
      u16(n),
      u16(n),
      u32(size),
      u32(offset),
      u16(0),
    );
    const result = new Uint8Array(offset + size + 22);
    let i = 0;
    for (const chunk of out) {
      result.set(chunk, i);
      i += chunk.length;
    }
    return result;
  }
  function workbook(data) {
    const { columns, records } = run(data);
    const rel =
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    const link = (kind, target) =>
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' +
      rel +
      "/" +
      kind +
      '" Target="' +
      target +
      '"/></Relationships>';
    function cell(value) {
      if (value == null) return "<c/>";
      if (typeof value === "number")
        return "<c><v>" + number(value, "cell") + "</v></c>";
      if (typeof value === "boolean")
        return '<c t="b"><v>' + Number(value) + "</v></c>";
      const s = String(value);
      requireValue(s.length <= 32767, "Cell exceeds 32767 characters");
      const clean = s
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      return (
        '<c t="inlineStr"><is><t xml:space="preserve">' +
        clean +
        "</t></is></c>"
      );
    }
    const row = (values) => "<row>" + values.map(cell).join("") + "</row>";
    const sheet =
      row(columns) +
      records
        .map((r) =>
          row(columns.map((k) => (Object.hasOwn(r, k) ? r[k] : null))),
        )
        .join("");
    return zip({
      "[Content_Types].xml":
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      "_rels/.rels": link("officeDocument", "xl/workbook.xml"),
      "xl/workbook.xml":
        '<workbook xmlns="' +
        ns +
        '" xmlns:r="' +
        rel +
        '"><sheets><sheet name="Bloom" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": link("worksheet", "worksheets/sheet1.xml"),
      "xl/worksheets/sheet1.xml":
        '<worksheet xmlns="' +
        ns +
        '"><sheetData>' +
        sheet +
        "</sheetData></worksheet>",
    });
  }
  async function fromAPI(getView, id) {
    requireValue(
      ["01", "02", "03", "09", "10", "11", "16", "17", "19"].includes(id),
      "Unknown data service",
    );
    const records = [];
    let more = true;
    while (more) {
      const result = await getView(id + "/view?offset=" + records.length);
      requireValue(
        result.module === id && result.api === 1 && !result.stale,
        "Incompatible or stale view",
      );
      rows(result.records, "records");
      requireValue(
        !result.more || result.records.length,
        "Empty page with more records",
      );
      records.push(...result.records);
      more = result.more;
      requireValue(records.length <= 100000, "Narrow the export");
    }
    return run({ records });
  }

  const api = Object.freeze({ ...metadata, run, workbook, fromAPI });
  if (typeof module === "object" && module.exports) module.exports = api;
  else (globalThis.BloomModules ??= {})[metadata.id] = api;
})();
