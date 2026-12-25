/* Четене на файлове с думи в самия браузър: Word (.docx), PDF, TXT, CSV. Файлът не се изпраща никъде. */
(function () {
  "use strict";
  const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";      // зарежда се само при внасяне на PDF

  // ---------- .docx е zip архив с XML вътре
  async function unzip(buffer, name) {
    const v = new DataView(buffer), bytes = new Uint8Array(buffer);
    let end = v.byteLength - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error("Файлът не е истински .docx.");
    let p = v.getUint32(end + 16, true);
    for (let n = v.getUint16(end + 10, true); n > 0; n--) {
      const nameLen = v.getUint16(p + 28, true), size = v.getUint32(p + 20, true), at = v.getUint32(p + 42, true);
      if (new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen)) === name) {
        const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
        const part = bytes.slice(start, start + size);
        if (v.getUint16(p + 10, true) === 0) return new TextDecoder().decode(part);
        return new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
      }
      p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    throw new Error("В .docx файла няма текст.");
  }

  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const kids = (el, name) => [...el.children].filter(c => c.namespaceURI === W && c.localName === name);
  function paragraphText(p) {
    let out = "";
    for (const n of p.getElementsByTagNameNS(W, "*")) {
      if (n.localName === "t") out += n.textContent;
      else if (n.localName === "tab" && n.parentNode.localName === "r") out += "\t";
      else if (n.localName === "br" || n.localName === "cr") out += "\n";
    }
    return out;
  }
  function tableRows(tbl) {
    const rows = [];
    for (const tr of kids(tbl, "tr")) {
      const row = [], above = rows[rows.length - 1] || [];
      for (const tc of kids(tr, "tc")) {
        const pr = kids(tc, "tcPr")[0], span = pr && kids(pr, "gridSpan")[0], merge = pr && kids(pr, "vMerge")[0];
        let text = kids(tc, "p").map(paragraphText).join("\n");
        if (merge && merge.getAttributeNS(W, "val") !== "restart") text = above[row.length] || "";
        for (let i = span ? +span.getAttributeNS(W, "val") || 1 : 1; i > 0; i--) row.push(text);
      }
      rows.push(row);
    }
    return rows;
  }
  async function parseDocx(buffer, skipped) {
    const xml = new DOMParser().parseFromString(await unzip(buffer, "word/document.xml"), "application/xml");
    const body = xml.getElementsByTagNameNS(W, "body")[0];
    if (!body) throw new Error("В .docx файла няма текст.");
    const out = [];
    for (const t of kids(body, "tbl")) out.push(...Core.pairsFromRows(tableRows(t), skipped));
    for (const p of kids(body, "p")) out.push(...Core.pairsFromLines(Core.splitLines(paragraphText(p)), skipped));
    return out;
  }

  // ---------- PDF: редовете и колоните се познават по мястото на текста
  function pageRows(items) {
    const lines = [];
    for (const it of items) {
      if (!it.str.trim()) continue;
      const h = Math.abs(it.transform[3]) || it.height || 10, x = it.transform[4], y = it.transform[5];
      let line = lines.find(l => Math.abs(l.y - y) < h * 0.45);
      if (!line) lines.push(line = { y, parts: [] });
      line.parts.push({ x, end: x + it.width, h, str: it.str });
    }
    lines.sort((a, b) => b.y - a.y);
    return lines.map(l => {
      const cells = [];
      let last = null;
      for (const p of l.parts.sort((a, b) => a.x - b.x)) {
        const gap = last ? p.x - last.end : 0;
        if (!last || gap > Math.max(p.h * 1.1, 9)) cells.push(p.str);
        else cells[cells.length - 1] += (gap > p.h * 0.15 && !/\s$/.test(cells[cells.length - 1]) ? " " : "") + p.str;
        last = p;
      }
      return cells.length > 1 && /^\s*(\d+[.)]?|[•·*▪-])\s*$/.test(cells[0]) ? cells.slice(1) : cells;   // номер на реда
    });
  }
  async function parsePdf(buffer, skipped) {
    let lib;
    try {
      lib = await import(PDFJS + "pdf.min.mjs");
    } catch (e) {
      throw new Error("За четене на PDF е нужен интернет. Проверете връзката и опитайте пак.");
    }
    lib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs";
    const pdf = await lib.getDocument({ data: buffer, isEvalSupported: false }).promise;
    const out = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      out.push(...Core.pairsFromRows(pageRows((await page.getTextContent()).items), skipped));
    }
    pdf.destroy();
    return out;
  }

  function decode(buffer) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
    catch (e) { return new TextDecoder("windows-1251").decode(buffer); }
  }

  /* {pairs, skipped} */
  async function parseFile(file) {
    const ext = (/\.[^.]+$/.exec(file.name.toLowerCase()) || [""])[0], skipped = [], buffer = await file.arrayBuffer();
    if (ext === ".docx") return { pairs: await parseDocx(buffer, skipped), skipped };
    if (ext === ".pdf") return { pairs: await parsePdf(buffer, skipped), skipped };
    if ([".txt", ".csv", ".tsv"].includes(ext)) return { pairs: Core.pairsFromText(decode(buffer), ext === ".csv", skipped), skipped };
    if (ext === ".doc") throw new Error("Старият формат .doc не се поддържа. Отворете файла в Word и го запишете като .docx.");
    throw new Error("Този вид файл не се поддържа: " + (ext || "без разширение"));
  }
  window.Files = { parseFile, decode };
})();
