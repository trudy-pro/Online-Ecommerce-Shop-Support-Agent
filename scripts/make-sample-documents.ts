/**
 * Writes the four made-up sample documents in docs/sample-documents/, one per
 * accepted file type, for trying the upload page and for parser tests:
 *
 *   delivery.txt, returns.docx, damaged-books.pdf, ebooks.pptx
 *
 *   npm run samples
 *
 * The shop, fees and addresses are invented. The output is the same bytes
 * every time, so the committed files only change when the text changes.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { strToU8, zipSync, type Zippable } from "fflate";

const OUT = join(process.cwd(), "docs", "sample-documents");
const NOTE = "Made-up document for testing. Lantern Lane Books is not a real shop and none of this is a real policy.";
const FIXED_TIME = new Date("2026-01-01T00:00:00Z");

type Doc = { title: string; sections: { heading: string; paragraphs: string[] }[] };

export const DELIVERY: Doc = {
  title: "Lantern Lane Books - Delivery",
  sections: [
    {
      heading: "Where we deliver",
      paragraphs: [
        "We deliver to Switzerland and to Germany, Austria, France and Italy. We do not deliver to post office boxes.",
      ],
    },
    {
      heading: "Delivery times",
      paragraphs: [
        "Books in stock leave our warehouse within 1 working day. Delivery in Switzerland takes 1 to 2 working days after dispatch. Delivery to EU countries takes 3 to 5 working days after dispatch.",
        "Books marked 'ships in 2 weeks' are ordered from the publisher first. The order is sent in one parcel when everything has arrived.",
      ],
    },
    {
      heading: "Delivery fees",
      paragraphs: [
        "Switzerland: CHF 1.11 per order. Free from CHF 99.99.",
        "EU countries: EUR 2.22 per order. Free from EUR 99.99.",
        "Customs: orders to the EU are sent with duties paid. The customer pays nothing extra on delivery.",
      ],
    },
    {
      heading: "Tracking",
      paragraphs: ["Every parcel has a tracking link, sent by email on the day of dispatch."],
    },
  ],
};

export const RETURNS: Doc = {
  title: "Lantern Lane Books - Returns",
  sections: [
    {
      heading: "Return period",
      paragraphs: [
        "Printed books can be returned within 30 days of delivery, unread and in their original condition.",
        "E-books and audiobooks cannot be returned once they have been downloaded.",
      ],
    },
    {
      heading: "How to return a book",
      paragraphs: [
        "1. Open the order in the customer account and choose 'Return'.",
        "2. Print the return label and attach it to the parcel.",
        "3. Hand the parcel in at any post office. The return label is free in Switzerland. From EU countries the customer pays the postage.",
      ],
    },
    {
      heading: "Refunds",
      paragraphs: [
        "The refund goes back to the original payment method within 10 working days of the return arriving. Staff cannot promise refunds in chat; the returns team checks each parcel first.",
      ],
    },
  ],
};

export const DAMAGED: Doc = {
  title: "Lantern Lane Books - Damaged or wrong books",
  sections: [
    {
      heading: "What to do",
      paragraphs: [
        "If a book arrives damaged or the wrong book arrives, the customer reports it within 14 days of delivery, with a photo of the book and of the parcel.",
        "Report it through the customer account under 'Report a problem'. A replacement is sent as soon as the photos are checked, usually within 2 working days.",
      ],
    },
    {
      heading: "Keeping the damaged book",
      paragraphs: [
        "Customers do not need to send a damaged book back unless the returns team asks for it. A wrong book is sent back with a free return label.",
      ],
    },
    {
      heading: "Out of stock",
      paragraphs: [
        "If no replacement is in stock, the returns team offers a refund instead. Staff never promise a refund themselves.",
      ],
    },
  ],
};

export const EBOOKS: Doc = {
  title: "Lantern Lane Books - E-books",
  sections: [
    {
      heading: "Formats",
      paragraphs: ["Our e-books come as EPUB files. Some titles are also available as PDF. Kindle devices are not supported."],
    },
    {
      heading: "Downloading",
      paragraphs: [
        "After payment, the e-book appears under 'My e-books' in the customer account. It can be downloaded up to 5 times, on up to 3 devices.",
      ],
    },
    {
      heading: "Problems",
      paragraphs: [
        "If a download fails, the customer should try another browser first. If it still fails, staff can reset the download counter once per order.",
        "E-books cannot be returned once downloaded. A faulty file is replaced.",
      ],
    },
  ],
};

const lines = (doc: Doc) => [
  doc.title,
  NOTE,
  ...doc.sections.flatMap((s) => [s.heading, ...s.paragraphs]),
];

const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function zip(files: Record<string, string>): Uint8Array {
  const entries: Zippable = {};
  for (const [name, content] of Object.entries(files)) entries[name] = [strToU8(content), { mtime: FIXED_TIME }];
  return zipSync(entries, { level: 6 });
}

export function makeTxt(doc: Doc): Uint8Array {
  const parts = [doc.title, NOTE, ...doc.sections.map((s) => [s.heading, ...s.paragraphs].join("\n"))];
  return strToU8(parts.join("\n\n") + "\n");
}

export function makeDocx(doc: Doc): Uint8Array {
  const para = (text: string, style?: string) =>
    `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`;
  const body = [
    para(doc.title, "Title"),
    para(NOTE),
    ...doc.sections.flatMap((s) => [para(s.heading, "Heading1"), ...s.paragraphs.map((p) => para(p))]),
  ].join("");
  return zip({
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels":
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  });
}

export function makePptx(doc: Doc): Uint8Array {
  const slides = [
    { title: doc.title, body: [NOTE] },
    ...doc.sections.map((s) => ({ title: s.heading, body: s.paragraphs })),
  ];
  const P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const shape = (id: number, name: string, paras: string[]) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${paras
      .map((t) => `<a:p><a:r><a:t>${xml(t)}</a:t></a:r></a:p>`)
      .join("")}</p:txBody></p:sp>`;
  const files: Record<string, string> = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>${slides
      .map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`)
      .join("")}</Types>`,
    "_rels/.rels":
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>',
    "ppt/presentation.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${P}><p:sldIdLst>${slides
      .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`)
      .join("")}</p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slides
      .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`)
      .join("")}</Relationships>`,
  };
  slides.forEach((s, i) => {
    files[`ppt/slides/slide${i + 1}.xml`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${P}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shape(2, "Title", [s.title])}${shape(3, "Body", s.body)}</p:spTree></p:cSld></p:sld>`;
  });
  return zip(files);
}

/** A one-page PDF with plain Helvetica text, built by hand. ASCII text only. */
export function makePdf(doc: Doc): Uint8Array {
  const wrap = (text: string, width = 88) => {
    const out: string[] = [];
    let line = "";
    for (const word of text.split(" ")) {
      if (line && line.length + 1 + word.length > width) {
        out.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) out.push(line);
    return out;
  };
  const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const rows: { text: string; size: number; gap: number }[] = [];
  rows.push({ text: doc.title, size: 16, gap: 24 });
  for (const l of wrap(NOTE)) rows.push({ text: l, size: 10, gap: 14 });
  for (const s of doc.sections) {
    rows.push({ text: s.heading, size: 13, gap: 26 });
    for (const p of s.paragraphs) {
      wrap(p).forEach((l, i) => rows.push({ text: l, size: 10, gap: i === 0 ? 18 : 13 }));
    }
  }
  let y = 800;
  const content = rows
    .map((r) => {
      y -= r.gap;
      return `BT /F1 ${r.size} Tf 50 ${y} Td (${esc(r.text)}) Tj ET`;
    })
    .join("\n");

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, "latin1"));
}

export const SAMPLES = {
  "delivery.txt": () => makeTxt(DELIVERY),
  "returns.docx": () => makeDocx(RETURNS),
  "damaged-books.pdf": () => makePdf(DAMAGED),
  "ebooks.pptx": () => makePptx(EBOOKS),
} as const;

export { lines as documentLines };

if (process.argv[1]?.endsWith("make-sample-documents.ts")) {
  mkdirSync(OUT, { recursive: true });
  for (const [name, make] of Object.entries(SAMPLES)) {
    writeFileSync(join(OUT, name), make());
    console.log(`Wrote docs/sample-documents/${name}`);
  }
}
