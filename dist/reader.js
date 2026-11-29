/* Private, browser-local readers. No document bytes are sent to a service. */
(() => {
  "use strict";
  const assetRoot = new URL(
    "vendor/",
    document.currentScript?.src || location.href,
  );
  const decoder = new TextDecoder();
  const limits = Object.freeze({
    archive: 80 * 1024 ** 2,
    member: 24 * 1024 ** 2,
    entries: 6000,
    pages: 40,
    pixels: 5_000_000,
  });
  const extension = (name) => (name.split(".").pop() || "").toLowerCase();
  const extensions = Object.freeze([
    "zip",
    "pdf",
    "xlsx",
    "csv",
    "docx",
    "eml",
    "edi",
    "jpg",
    "jpeg",
    "png",
    "webp",
    "html",
    "htm",
    "txt",
  ]);
  function fileIssue(file) {
    const kind = extension(file.name);
    if (!extensions.includes(kind)) return "Unsupported file format.";
    if (kind === "zip" && (file.size > limits.archive || file.size < 22))
      return "ZIP size is outside the supported range (80 MiB maximum).";
    if (kind !== "zip" && file.size > limits.member)
      return "Document exceeds the 24 MiB local parsing limit.";
    if (!file.size) return "This file is empty.";
    return "";
  }
  const basename = (path) => path.split("/").pop();
  const nodeChildren = (el, localName) =>
    Array.from(el?.children || []).filter(
      (node) => node.localName === localName,
    );
  const descendants = (el, name) =>
    Array.from(el?.getElementsByTagNameNS("*", name) || []);

  function xml(text) {
    if (/<!DOCTYPE\b/i.test(text))
      throw Error("External document type declarations are unsupported.");
    const root = new DOMParser().parseFromString(text, "application/xml");
    if (descendants(root, "parsererror").length)
      throw Error("The document contains unreadable XML.");
    return root;
  }

  async function hash(file) {
    if (!globalThis.crypto?.subtle)
      throw Error(
        "Open the workspace on HTTPS or localhost to fingerprint evidence.",
      );
    const digest = await crypto.subtle.digest(
      "SHA-256",
      await file.arrayBuffer(),
    );
    return Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  }

  const crcTable = Uint32Array.from({ length: 256 }, (_, v) => {
    for (let i = 0; i < 8; i++) v = v & 1 ? (v >>> 1) ^ 0xedb88320 : v >>> 1;
    return v >>> 0;
  });

  async function inflateMember(packed, meta) {
    let stream = packed.stream();
    if (meta.method === 8)
      stream = stream.pipeThrough(new DecompressionStream("deflate-raw"));
    else if (meta.method !== 0)
      throw Error("This ZIP compression method is unsupported.");
    const reader = stream.getReader();
    const chunks = [];
    let size = 0;
    let crc = 0xffffffff;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limits.member || size > meta.size)
          throw Error("ZIP member exceeds its declared size.");
        for (let i = 0; i < value.length; i++)
          crc = (crc >>> 8) ^ crcTable[(crc ^ value[i]) & 255];
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    if (size !== meta.size || (crc ^ 0xffffffff) >>> 0 !== meta.crc)
      throw Error("ZIP member failed its byte count or CRC check.");
    return new File(chunks, meta.name);
  }

  // Read the ZIP directory first. Unselected entries never leave their compressed slices.
  async function zipDirectory(file) {
    if (file.size > limits.archive || file.size < 22)
      throw Error("ZIP size is outside the supported range.");
    const bytes = new Uint8Array(
      await file.slice(Math.max(0, file.size - 65557)).arrayBuffer(),
    );
    const tail = new DataView(bytes.buffer);
    let end = tail.byteLength - 22;
    while (
      end >= 0 &&
      !(
        tail.getUint32(end, true) === 0x06054b50 &&
        end + 22 + tail.getUint16(end + 20, true) === tail.byteLength
      )
    )
      end--;
    if (end < 0 || tail.getUint32(end + 4, true) !== 0)
      throw Error("A complete single-volume ZIP is required.");
    const count = tail.getUint16(end + 10, true);
    const size = tail.getUint32(end + 12, true);
    const offset = tail.getUint32(end + 16, true);
    if (
      count > limits.entries ||
      offset + size > file.size ||
      size > 4 * 1024 ** 2
    )
      throw Error("Unsupported ZIP directory size.");
    const directory = new DataView(
      await file.slice(offset, offset + size).arrayBuffer(),
    );
    const entries = [];
    const seen = new Set();
    let pos = 0;
    for (let i = 0; i < count; i++) {
      if (
        pos + 46 > directory.byteLength ||
        directory.getUint32(pos, true) !== 0x02014b50
      )
        throw Error("ZIP directory is incomplete.");
      const pathLength = directory.getUint16(pos + 28, true);
      const extraLength = directory.getUint16(pos + 30, true);
      const commentLength = directory.getUint16(pos + 32, true);
      const next = pos + 46 + pathLength + extraLength + commentLength;
      if (next > directory.byteLength)
        throw Error("ZIP member metadata is incomplete.");
      const path = decoder.decode(
        new Uint8Array(directory.buffer, pos + 46, pathLength),
      );
      const meta = {
        name: basename(path),
        size: directory.getUint32(pos + 24, true),
        crc: directory.getUint32(pos + 16, true),
        method: directory.getUint16(pos + 10, true),
      };
      const localOffset = directory.getUint32(pos + 42, true);
      const compressedSize = directory.getUint32(pos + 20, true);
      const encrypted = directory.getUint16(pos + 8, true) & 1;
      pos = next;
      if (
        !path ||
        path.endsWith("/") ||
        path.includes("\\") ||
        path.includes("\0") ||
        path.startsWith("/") ||
        path.split("/").some((s) => s === ".." || s === ".")
      )
        continue;
      if (seen.has(path))
        throw Error("ZIP contains ambiguous duplicate member paths.");
      seen.add(path);
      entries.push({
        name: meta.name,
        path,
        size: meta.size,
        read: async () => {
          if (encrypted) throw Error("This ZIP member is encrypted.");
          if (meta.size > limits.member)
            throw Error("Document exceeds the 24 MiB local parsing limit.");
          const header = new DataView(
            await file.slice(localOffset, localOffset + 30).arrayBuffer(),
          );
          if (
            header.byteLength !== 30 ||
            header.getUint32(0, true) !== 0x04034b50
          )
            throw Error("Invalid local ZIP member header.");
          const start =
            localOffset +
            30 +
            header.getUint16(26, true) +
            header.getUint16(28, true);
          if (start + compressedSize > offset)
            throw Error("Invalid ZIP member range.");
          return inflateMember(file.slice(start, start + compressedSize), meta);
        },
      });
    }
    return entries;
  }

  async function unpack(file) {
    if (extension(file.name) !== "zip")
      return [
        {
          name: file.name,
          path: file.webkitRelativePath || file.name,
          size: file.size,
          read: async () => file,
        },
      ];
    return zipDirectory(file);
  }

  async function office(file) {
    const entries = new Map(
      (await zipDirectory(file)).map((entry) => [entry.path, entry]),
    );
    return async function read(path, optional = false) {
      const entry = entries.get(path);
      if (!entry && optional) return null;
      if (!entry) throw Error("A required Office XML part is missing.");
      return xml(await (await entry.read()).text());
    };
  }

  function columnIndex(address) {
    const letters = /^[A-Z]+/i.exec(address)?.[0]?.toUpperCase();
    if (!letters) return -1;
    let value = 0;
    for (const c of letters) value = value * 26 + c.charCodeAt(0) - 64;
    return value - 1;
  }
  function isDateFormat(id, custom) {
    if (
      (id >= 14 && id <= 22) ||
      (id >= 27 && id <= 36) ||
      (id >= 45 && id <= 47) ||
      (id >= 50 && id <= 58)
    )
      return true;
    return /(?:yy|dd|mm?\/d|d[\/-]m)/i.test(
      (custom || "").replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ""),
    );
  }
  function dateString(number, epoch1904) {
    const base = epoch1904
      ? Date.UTC(1904, 0, 1)
      : Date.UTC(1899, 11, number < 60 ? 31 : 30);
    const date = new Date(base + Math.round(number * 86400000));
    if (!Number.isFinite(date.getTime())) return String(number);
    return Number.isInteger(number)
      ? date.toISOString().slice(0, 10)
      : date.toISOString().replace(/\.000Z$/, "Z");
  }
  async function readWorkbook(file, out) {
    const read = await office(file);
    const [book, rels, shared, styles] = await Promise.all([
      read("xl/workbook.xml"),
      read("xl/_rels/workbook.xml.rels"),
      read("xl/sharedStrings.xml", true),
      read("xl/styles.xml", true),
    ]);
    const sharedStrings = descendants(shared, "si").map((node) =>
      descendants(node, "t")
        .map((t) => t.textContent)
        .join(""),
    );
    const paths = new Map(
      descendants(rels, "Relationship")
        .filter((n) => n.getAttribute("TargetMode") !== "External")
        .map((n) => [n.getAttribute("Id"), n.getAttribute("Target")]),
    );
    const formats = new Map(
      descendants(styles, "numFmt").map((n) => [
        +n.getAttribute("numFmtId"),
        n.getAttribute("formatCode"),
      ]),
    );
    const dateStyles = nodeChildren(
      descendants(styles, "cellXfs")[0],
      "xf",
    ).map((n) => {
      const id = +n.getAttribute("numFmtId");
      return isDateFormat(id, formats.get(id));
    });
    const epoch1904 = /^(1|true)$/i.test(
      descendants(book, "workbookPr")[0]?.getAttribute("date1904"),
    );
    for (const sheet of descendants(book, "sheet")) {
      const relation = Array.from(sheet.attributes).find(
        (a) => a.localName === "id",
      )?.value;
      const target = paths.get(relation);
      if (!target || !target.includes("worksheets/")) continue;
      const path = new URL(
        target,
        "https://workbook.invalid/xl/workbook.xml",
      ).pathname.slice(1);
      const worksheet = await read(path);
      const rows = [];
      for (const row of descendants(worksheet, "row")) {
        const cells = [];
        for (const c of nodeChildren(row, "c")) {
          const col = columnIndex(c.getAttribute("r") || "");
          const index = col < 0 ? cells.length : col;
          if (index > 16383)
            throw Error(
              "A workbook cell is outside the supported column range.",
            );
          const type = c.getAttribute("t");
          const v = nodeChildren(c, "v")[0]?.textContent || "";
          let value = v;
          if (type === "s") value = sharedStrings[+v] ?? "";
          else if (type === "inlineStr")
            value = descendants(c, "t")
              .map((t) => t.textContent)
              .join("");
          else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
          else if (type === "d")
            value = v.replace(/T00:00:00(?:\.000)?Z?$/, "");
          else if (
            v &&
            (!type || type === "n") &&
            dateStyles[+(c.getAttribute("s") || 0)] &&
            Number.isFinite(+v)
          )
            value = dateString(+v, epoch1904);
          if (
            !v &&
            nodeChildren(c, "f").length &&
            !out.warnings.includes("Some formulas have no cached value.")
          )
            out.warnings.push("Some formulas have no cached value.");
          while (cells.length < index) cells.push("");
          cells[index] = value;
        }
        const number = Number(row.getAttribute("r")) || rows.length + 1;
        if (cells.some((v) => v !== "")) rows.push({ row: number, cells });
      }
      out.sheets.push({ name: sheet.getAttribute("name"), rows });
    }
  }

  function csvRows(text) {
    const rows = [];
    let cells = [];
    let value = "";
    let quoted = false;
    let row = 1;
    text = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') {
          value += '"';
          i++;
        } else if (quoted || value === "") quoted = !quoted;
        else value += c;
      } else if (c === "," && !quoted) {
        cells.push(value);
        value = "";
      } else if ((c === "\r" || c === "\n") && !quoted) {
        if (c === "\r" && text[i + 1] === "\n") i++;
        cells.push(value);
        rows.push({ row: row++, cells });
        cells = [];
        value = "";
      } else value += c;
    }
    if (quoted) throw Error("Unclosed quoted field in CSV.");
    if (cells.length || value) {
      cells.push(value);
      rows.push({ row, cells });
    }
    return rows;
  }
  let pdfModule;
  async function pdfLibrary() {
    if (!pdfModule)
      pdfModule = import(new URL("pdf/pdf.min.mjs", assetRoot).href).then(
        (mod) => {
          mod.GlobalWorkerOptions.workerSrc = new URL(
            "pdf/pdf.worker.min.mjs",
            assetRoot,
          ).href;
          return mod;
        },
      );
    return pdfModule;
  }
  function pageText(items) {
    const positioned = items
      .filter((item) => item.str?.trim())
      .map((item) => ({
        text: item.str,
        x: item.transform[4],
        y: item.transform[5],
        width: item.width,
        height: Math.abs(item.height) || 10,
      }));
    positioned.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const item of positioned) {
      let line = lines[lines.length - 1];
      if (
        !line ||
        Math.abs(line.y - item.y) > Math.min(2.3, item.height * 0.22)
      ) {
        line = { y: item.y, runs: [] };
        lines.push(line);
      }
      line.runs.push(item);
    }
    return lines
      .map((line) => {
        line.runs.sort((a, b) => a.x - b.x);
        let result = "";
        let previous;
        for (const run of line.runs) {
          if (previous) {
            const gap = run.x - previous.x - previous.width;
            if (gap > Math.max(4, run.height * 0.58)) result += "   ";
            else if (gap > 0.65 && !/\s$/.test(result) && !/^\s/.test(run.text))
              result += " ";
          }
          result += run.text;
          previous = run;
        }
        return result.trim();
      })
      .join("\n");
  }
  let ocrWorker;
  let progressSink;
  let recognitionQueue = Promise.resolve();
  function recognize(image, onProgress) {
    const job = recognitionQueue.then(async () => {
      progressSink = onProgress;
      if (!ocrWorker) {
        const { default: ocr } = await import(
          new URL("ocr/tesseract.esm.min.js", assetRoot).href
        );
        ocrWorker = await ocr.createWorker(["eng", "fra"], 1, {
          corePath: new URL("ocr/tesseract-core-lstm.js", assetRoot).href,
          workerPath: new URL("ocr/worker.min.js", assetRoot).href,
          langPath: new URL("ocr/", assetRoot).href.replace(/\/$/, ""),
          workerBlobURL: false,
          cacheMethod: "none",
          gzip: true,
          logger: (m) => {
            if (m.status === "recognizing text")
              progressSink?.(`Local OCR · ${Math.round(m.progress * 100)}%`);
          },
        });
        await ocrWorker.setParameters({ preserve_interword_spaces: "1" });
      }
      try {
        const result = await ocrWorker.recognize(image);
        return {
          text: result.data.text.trim(),
          confidence: result.data.confidence,
        };
      } finally {
        progressSink = null;
      }
    });
    recognitionQueue = job.catch(() => {});
    return job;
  }
  async function shutdown() {
    await recognitionQueue;
    if (ocrWorker) await ocrWorker.terminate();
    ocrWorker = null;
  }
  async function ocrPage(image, loc, out, onProgress) {
    out.ocr = true;
    onProgress?.(`Recognizing ${loc.toLowerCase()} locally`);
    const result = await recognize(image, onProgress);
    out.pages.push({
      locator: loc,
      text: result.text,
      method: "OCR",
      confidence: result.confidence,
    });
    out.warnings.push(
      result.text
        ? `${loc} uses OCR (${result.confidence}% recognition confidence). Check identifiers and table columns against the original.`
        : `${loc} was unreadable after OCR.`,
    );
  }
  async function readPdf(file, out, onProgress) {
    const pdf = await pdfLibrary();
    const task = pdf.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      isEvalSupported: false,
      enableXfa: false,
      stopAtErrors: true,
      disableFontFace: true,
      standardFontDataUrl: new URL("pdf/standard_fonts/", assetRoot).href,
      wasmUrl: new URL("pdf/wasm/", assetRoot).href,
    });
    try {
      const document = await task.promise;
      if (document.numPages > limits.pages)
        throw Error("Document exceeds the 40-page local parsing limit.");
      for (let n = 1; n <= document.numPages; n++) {
        const page = await document.getPage(n);
        const locator = `Page ${n}`;
        const content = await page.getTextContent();
        const text = pageText(content.items);
        if (text.replace(/\s/g, "").length >= 16)
          out.pages.push({ locator, text, method: "Text" });
        else {
          const basic = page.getViewport({ scale: 1 });
          const scale = Math.min(
            2.8,
            Math.sqrt(limits.pixels / (basic.width * basic.height)),
          );
          const viewport = page.getViewport({ scale });
          const canvas = window.document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          try {
            await page.render({ canvas, viewport, background: "white" })
              .promise;
            await ocrPage(canvas, locator, out, onProgress);
          } finally {
            canvas.width = canvas.height = 0;
          }
        }
        page.cleanup();
      }
    } finally {
      await task.destroy();
    }
  }
  async function readImage(file, out, onProgress) {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    try {
      const scale = Math.min(
        1,
        Math.sqrt(limits.pixels / (bitmap.width * bitmap.height)),
      );
      canvas.width = Math.ceil(bitmap.width * scale);
      canvas.height = Math.ceil(bitmap.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      await ocrPage(canvas, "Image 1", out, onProgress);
    } finally {
      bitmap.close();
      canvas.width = canvas.height = 0;
    }
  }
  function headersAndBody(raw) {
    const m = /\r?\n\r?\n/.exec(raw);
    if (!m) return { headers: "", body: raw };
    return {
      headers: raw.slice(0, m.index).replace(/\r?\n[ \t]+/g, " "),
      body: raw.slice(m.index + m[0].length),
    };
  }
  function header(headers, key) {
    const text = headers
      .split(/\r?\n/)
      .find((line) => line.toLowerCase().startsWith(key.toLowerCase() + ":"));
    return text ? text.slice(text.indexOf(":") + 1).trim() : "";
  }
  function mimeBody(headers, raw, depth = 0) {
    const type = header(headers, "Content-Type");
    if (
      depth > 8 ||
      /^attachment/i.test(header(headers, "Content-Disposition"))
    )
      return "";
    if (/^multipart\//i.test(type)) {
      const delimiter = /\bboundary\s*=\s*(?:"([^"]+)"|([^\s;]+))/i.exec(type);
      if (!delimiter) return "";
      const parts = raw
        .split("--" + (delimiter[1] || delimiter[2]))
        .slice(1)
        .filter((v) => !v.startsWith("--"))
        .map((v) => headersAndBody(v.replace(/^\r?\n/, "")));
      const texts = parts.filter((p) =>
        /^text\/plain|^multipart\//i.test(header(p.headers, "Content-Type")),
      );
      return (texts.length ? texts : parts)
        .map((p) => mimeBody(p.headers, p.body, depth + 1))
        .filter(Boolean)
        .join("\n");
    }
    if (type && !/^text\/(?:plain|html)\b/i.test(type)) return "";
    const encoding = header(headers, "Content-Transfer-Encoding").toLowerCase();
    const charset = /charset\s*=\s*"?([^;"\s]+)/i.exec(type)?.[1] || "utf-8";
    let text = raw;
    if (encoding === "base64")
      text = new TextDecoder(charset).decode(
        Uint8Array.from(atob(raw.replace(/\s/g, "")), (c) => c.charCodeAt(0)),
      );
    if (encoding === "quoted-printable") {
      const input = new TextEncoder().encode(raw.replace(/=\r?\n/g, ""));
      const decoded = [];
      let pos = 0;
      while (pos < input.length) {
        const pair = String.fromCharCode(input[pos + 1], input[pos + 2]);
        if (input[pos] === 61 && /^[a-f0-9]{2}$/i.test(pair)) {
          decoded.push(parseInt(pair, 16));
          pos += 3;
        } else decoded.push(input[pos++]);
      }
      text = new TextDecoder(charset).decode(new Uint8Array(decoded));
    }
    if (/^text\/html/i.test(type))
      return detachedHtml(text).body.textContent.trim();
    return text.replace(/\r\n/g, "\n").trim();
  }
  function detachedHtml(text) {
    // A template keeps embedded resources inert while collecting human-readable source text.
    const body = document.createElement("template");
    body.innerHTML = text;
    body.content
      .querySelectorAll("script,style,noscript")
      .forEach((n) => n.remove());
    return { body: body.content };
  }
  async function parse(file, path = file.name, onProgress) {
    const name = basename(path);
    const kind = extension(name);
    if (file.size > limits.member)
      throw Error("Document exceeds the 24 MiB local parsing limit.");
    const out = {
      id: await hash(file),
      name,
      path,
      kind,
      pages: [],
      sheets: [],
      warnings: [],
      ocr: false,
    };
    onProgress?.("Reading document locally");
    if (kind === "pdf") await readPdf(file, out, onProgress);
    else if (["jpg", "jpeg", "png", "webp"].includes(kind))
      await readImage(file, out, onProgress);
    else if (kind === "xlsx") await readWorkbook(file, out);
    else if (kind === "csv")
      out.sheets.push({ name: "CSV", rows: csvRows(await file.text()) });
    else if (kind === "docx") {
      const read = await office(file);
      const root = await read("word/document.xml");
      const text = descendants(root, "p")
        .map((p) =>
          descendants(p, "t")
            .map((t) => t.textContent)
            .join(""),
        )
        .join("\n");
      out.pages.push({ locator: "Document body", text });
    } else if (kind === "eml") {
      const { headers, body } = headersAndBody(await file.text());
      out.pages.push(
        { locator: "Message headers", text: headers.replace(/\r\n/g, "\n") },
        { locator: "Message body", text: mimeBody(headers, body) },
      );
    } else if (kind === "html" || kind === "htm") {
      const { body } = detachedHtml(await file.text());
      out.pages.push({ locator: "Page body", text: body.textContent.trim() });
    } else if (kind === "txt" || kind === "edi")
      out.pages.push({
        locator: kind === "edi" ? "EDI transaction" : "Text body",
        text: await file.text(),
      });
    else throw Error("Unsupported file format.");
    if (
      !out.sheets.some((s) => s.rows.length) &&
      !out.pages.some((p) => p.text.trim())
    )
      out.warnings.push("No readable text or table rows were found.");
    return out;
  }
  globalThis.TraceReader = Object.freeze({
    unpack,
    parse,
    hash,
    shutdown,
    extensions,
    fileIssue,
    limits,
  });
})();
