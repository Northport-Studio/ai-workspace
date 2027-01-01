/**
 * A doc as a Word file (plan A33), made here in TypeScript: the box has no pandoc or LibreOffice, and nothing in the
 * lockfile writes `.docx`. The Markdown is read with markdown-it (the repo's one renderer, raw HTML off) and written
 * as WordprocessingML: headings, paragraphs, bold, italic, strikethrough, code, links, lists, quotes, code blocks,
 * rules, tables and math (Word equations, `omml.ts`). Pictures become their alt text. The parts are packed in a zip
 * without compression, with fixed timestamps, so the same doc always makes the same file.
 */
import { createMarkdown } from "@yard/shared/markdown";
import { mathPlugin } from "@yard/shared/math";
import { crc32 } from "node:zlib";
import { OMML_NS, ommlBlock, ommlInline, xml } from "./omml.ts";

// Math (`$…$`, `$$…$$`) becomes Word's own equations; TeX they cannot hold is written as TeX in the code face.
const md = createMarkdown({ linkify: true });
mathPlugin(md);
type Token = ReturnType<typeof md.parse>[number];

const XML_HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

interface RunStyle {
	b?: boolean;
	i?: boolean;
	s?: boolean;
	code?: boolean;
	link?: boolean;
}

function run(text: string, st: RunStyle): string {
	if (!text) return "";
	// CT_RPr's order: rStyle, rFonts, b, i, strike.
	const pr = [st.link ? `<w:rStyle w:val="Hyperlink"/>` : "", st.code ? `<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>` : "", st.b ? "<w:b/>" : "", st.i ? "<w:i/>" : "", st.s ? "<w:strike/>" : ""].join("");
	return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ""}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>`;
}

/** Links that leave the document: the only ones a Word file can follow. */
const EXTERNAL = /^(https?:|mailto:)/i;

class Writer {
	readonly links: string[] = [];
	readonly body: string[] = [];

	link(href: string): string {
		const at = this.links.indexOf(href);
		if (at >= 0) return `rId${at + 2}`;
		this.links.push(href);
		return `rId${this.links.length + 1}`;
	}

	inline(children: readonly Token[], base: RunStyle = {}): string {
		const st: RunStyle = { ...base };
		let out = "";
		let open = false;
		for (const t of children) {
			switch (t.type) {
				case "text":
					out += run(t.content, st);
					break;
				case "code_inline":
					out += run(t.content, { ...st, code: true });
					break;
				case "math_inline":
					out += ommlInline(t.content) ?? run(t.content, { ...st, code: true });
					break;
				case "softbreak":
					out += run(" ", st);
					break;
				case "hardbreak":
					out += "<w:r><w:br/></w:r>";
					break;
				case "strong_open":
				case "strong_close":
					st.b = t.type === "strong_open" || base.b;
					break;
				case "em_open":
				case "em_close":
					st.i = t.type === "em_open" || base.i;
					break;
				case "s_open":
				case "s_close":
					st.s = t.type === "s_open";
					break;
				case "link_open": {
					const href = t.attrGet("href") ?? "";
					if (EXTERNAL.test(href)) {
						out += `<w:hyperlink r:id="${this.link(href)}">`;
						open = true;
						st.link = true;
					}
					break;
				}
				case "link_close":
					if (open) out += "</w:hyperlink>";
					open = false;
					st.link = false;
					break;
				case "image":
					out += run(t.content ? `[${t.content}]` : "[picture]", { ...st, i: true });
					break;
				default:
					if (t.content) out += run(t.content, st);
			}
		}
		if (open) out += "</w:hyperlink>";
		return out;
	}

	paragraph(runs: string, o: { style?: string; indent?: number; border?: boolean } = {}): void {
		// CT_PPr's order: pStyle, pBdr, ind.
		const pr = [o.style ? `<w:pStyle w:val="${o.style}"/>` : "", o.border ? `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr>` : "", o.indent ? `<w:ind w:left="${o.indent}" w:hanging="${o.indent > 0 ? 280 : 0}"/>` : ""].join("");
		this.body.push(`<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ""}${runs}</w:p>`);
	}
}

function table(rows: { header: boolean; cells: string[] }[]): string {
	const cols = Math.max(1, ...rows.map((r) => r.cells.length));
	const width = Math.floor(9000 / cols);
	const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BBBBBB"/>`;
	const borders = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(border).join("")}</w:tblBorders>`;
	const grid = `<w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(cols)}</w:tblGrid>`;
	const body = rows
		.map((r) => {
			const cells = Array.from({ length: cols }, (_, i) => r.cells[i] ?? "");
			return `<w:tr>${cells.map((c) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr><w:p>${c}</w:p></w:tc>`).join("")}</w:tr>`;
		})
		.join("");
	return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${borders}</w:tblPr>${grid}${body}</w:tbl>`;
}

/** The body of `word/document.xml` for `markdown`, and the external links it points at (rId2, rId3, …). */
export function markdownToWordBody(markdown: string): { body: string; links: string[] } {
	const w = new Writer();
	const tokens = md.parse(markdown, {});
	const lists: { ordered: boolean; n: number }[] = [];
	/** The prefix the next paragraph of a list item starts with ("• ", "3. "); empty after its first. */
	let prefix = "";
	let quote = 0;
	let heading = 0;
	let rows: { header: boolean; cells: string[] }[] | null = null;
	let header = false;
	let first = true;

	for (let i = 0; i < tokens.length; i++) {
		const t = tokens[i]!;
		switch (t.type) {
			case "heading_open":
				heading = Number(t.tag.slice(1)) || 1;
				break;
			case "heading_close":
				heading = 0;
				break;
			case "bullet_list_open":
			case "ordered_list_open":
				lists.push({ ordered: t.type === "ordered_list_open", n: Number(t.attrGet("start") ?? 1) });
				break;
			case "bullet_list_close":
			case "ordered_list_close":
				lists.pop();
				break;
			case "list_item_open": {
				const list = lists.at(-1)!;
				prefix = list.ordered ? `${list.n++}. ` : "• ";
				break;
			}
			case "blockquote_open":
				quote++;
				break;
			case "blockquote_close":
				quote--;
				break;
			case "thead_open":
				header = true;
				break;
			case "thead_close":
				header = false;
				break;
			case "table_open":
				rows = [];
				break;
			case "table_close":
				if (rows) w.body.push(table(rows));
				rows = null;
				break;
			case "tr_open":
				rows?.push({ header, cells: [] });
				break;
			case "inline": {
				if (rows) {
					rows.at(-1)?.cells.push(w.inline(t.children ?? [], { b: header }));
					break;
				}
				const indent = lists.length ? lists.length * 360 : 0;
				let runs = w.inline(t.children ?? []);
				if (prefix) runs = run(prefix, {}) + runs;
				prefix = "";
				// A doc's export starts with its title (`# Title`): that heading is the Word title.
				const style = heading ? (first && heading === 1 ? "Title" : `Heading${heading}`) : quote ? "Quote" : undefined;
				w.paragraph(runs, { style, indent });
				first = false;
				break;
			}
			case "math_block": {
				const para = ommlBlock(t.content);
				if (para) {
					w.paragraph(para, { indent: lists.length ? lists.length * 360 : 0 });
					first = false;
					break;
				}
			}
			// falls through: TeX the equations cannot hold is written as it is.
			case "fence":
			case "code_block":
				for (const line of t.content.replace(/\n$/, "").split("\n")) w.paragraph(run(line || " ", { code: true }), { style: "Code" });
				first = false;
				break;
			case "hr":
				w.paragraph("", { border: true });
				break;
		}
	}
	if (!w.body.length) w.paragraph("");
	return { body: w.body.join(""), links: w.links };
}

const STYLES = (() => {
	const heading = (n: number, size: number) =>
		`<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${n < 3 ? 280 : 200}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
	return (
		XML_HEAD +
		`<w:styles xmlns:w="${W}">` +
		`<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
		`<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
		`<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/></w:rPr></w:style>` +
		[40, 30, 26, 22, 22, 22].map((size, i) => heading(i + 1, size)).join("") +
		`<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="BBBBBB"/></w:pBdr><w:ind w:left="360"/></w:pPr><w:rPr><w:i/><w:color w:val="555555"/></w:rPr></w:style>` +
		`<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F3F3F3"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/></w:rPr></w:style>` +
		`<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>` +
		`</w:styles>`
	);
})();

/** The `.docx` for a doc's exported Markdown (`docMarkdown`), titled `title` in its properties. */
export function markdownToDocx(markdown: string, title: string): Uint8Array {
	const { body, links } = markdownToWordBody(markdown);
	const document = `${XML_HEAD}<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:m="${OMML_NS}"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1020" w:right="907" w:bottom="1020" w:left="907" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
	const rels =
		`${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
		`<Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/>` +
		links.map((href, i) => `<Relationship Id="rId${i + 2}" Type="${R}/hyperlink" Target="${xml(href)}" TargetMode="External"/>`).join("") +
		`</Relationships>`;
	const parts: [string, string][] = [
		[
			"[Content_Types].xml",
			`${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
		],
		[
			"_rels/.rels",
			`${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
		],
		["docProps/core.xml", `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(title)}</dc:title></cp:coreProperties>`],
		["word/document.xml", document],
		["word/styles.xml", STYLES],
		["word/_rels/document.xml.rels", rels],
	];
	return storedZip(parts.map(([name, text]) => ({ name, data: new TextEncoder().encode(text) })));
}

/** A zip of `files`, stored (no compression), every entry dated 1980-01-01 so the bytes depend on the content only. */
export function storedZip(files: readonly { name: string; data: Uint8Array }[]): Uint8Array {
	const DOS_DATE = (0 << 9) | (1 << 5) | 1;
	const chunks: Uint8Array[] = [];
	const central: Uint8Array[] = [];
	let offset = 0;
	for (const file of files) {
		const name = new TextEncoder().encode(file.name);
		const crc = crc32(file.data) >>> 0;
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(0x0800, 6);
		local.writeUInt16LE(0, 8);
		local.writeUInt16LE(0, 10);
		local.writeUInt16LE(DOS_DATE, 12);
		local.writeUInt32LE(crc, 14);
		local.writeUInt32LE(file.data.byteLength, 18);
		local.writeUInt32LE(file.data.byteLength, 22);
		local.writeUInt16LE(name.byteLength, 26);
		local.writeUInt16LE(0, 28);
		chunks.push(local, name, file.data);
		const entry = Buffer.alloc(46);
		entry.writeUInt32LE(0x02014b50, 0);
		entry.writeUInt16LE(20, 4);
		entry.writeUInt16LE(20, 6);
		entry.writeUInt16LE(0x0800, 8);
		entry.writeUInt16LE(0, 10);
		entry.writeUInt16LE(0, 12);
		entry.writeUInt16LE(DOS_DATE, 14);
		entry.writeUInt32LE(crc, 16);
		entry.writeUInt32LE(file.data.byteLength, 20);
		entry.writeUInt32LE(file.data.byteLength, 24);
		entry.writeUInt16LE(name.byteLength, 28);
		entry.writeUInt32LE(offset, 42);
		central.push(entry, name);
		offset += 30 + name.byteLength + file.data.byteLength;
	}
	const size = central.reduce((n, c) => n + c.byteLength, 0);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(files.length, 8);
	end.writeUInt16LE(files.length, 10);
	end.writeUInt32LE(size, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...chunks, ...central, end]);
}
