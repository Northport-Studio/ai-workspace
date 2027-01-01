import { describe, expect, test } from "bun:test";
import { ommlBlock, ommlInline, parseMathml } from "./omml.ts";

/** The OMML without its run properties, so the shapes read at a glance. */
const shape = (omml: string | null): string =>
	(omml ?? "null")
		.replace(/<w:rPr>.*?<\/w:rPr>/g, "")
		.replace(/<m:r>(?:<m:rPr>(.*?)<\/m:rPr>)?<m:t xml:space="preserve">(.*?)<\/m:t><\/m:r>/g, (_, pr: string | undefined, t: string) => (pr ? `[${t}|${pr.replace(/<m:(\w+) m:val="([\w-]+)"\/>/g, " $1=$2").replace("<m:nor/>", " text").trim()}]` : `[${t}]`));

const inline = (tex: string) => shape(ommlInline(tex));

describe("TeX as Word equations", () => {
	test("letters, numbers and operators are runs; a word like sin is upright, text is text", () => {
		expect(inline("x+1")).toBe("<m:oMath>[x][+][1]</m:oMath>");
		expect(inline("\\sin x")).toBe("<m:oMath>[sin|sty=p][x]</m:oMath>");
		expect(inline("\\text{if } x")).toBe("<m:oMath>[if |text][x]</m:oMath>");
		expect(inline("\\mathbb{R} \\mathbf{v} \\mathrm{d}")).toBe("<m:oMath>[R|scr=double-struck sty=p][v|sty=b][d|sty=p]</m:oMath>");
	});

	test("fractions, binomials, scripts and roots", () => {
		expect(inline("\\frac{a}{b}")).toBe("<m:oMath><m:f><m:num>[a]</m:num><m:den>[b]</m:den></m:f></m:oMath>");
		expect(inline("\\binom{n}{k}")).toBe(`<m:oMath><m:d><m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/></m:dPr><m:e><m:f><m:fPr><m:type m:val="noBar"/></m:fPr><m:num>[n]</m:num><m:den>[k]</m:den></m:f></m:e></m:d></m:oMath>`);
		expect(inline("x^2")).toBe("<m:oMath><m:sSup><m:e>[x]</m:e><m:sup>[2]</m:sup></m:sSup></m:oMath>");
		expect(inline("x_i")).toBe("<m:oMath><m:sSub><m:e>[x]</m:e><m:sub>[i]</m:sub></m:sSub></m:oMath>");
		expect(inline("x_i^2")).toBe("<m:oMath><m:sSubSup><m:e>[x]</m:e><m:sub>[i]</m:sub><m:sup>[2]</m:sup></m:sSubSup></m:oMath>");
		expect(inline("\\sqrt{x}")).toBe(`<m:oMath><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>[x]</m:e></m:rad></m:oMath>`);
		expect(inline("\\sqrt[3]{x}")).toBe("<m:oMath><m:rad><m:deg>[3]</m:deg><m:e>[x]</m:e></m:rad></m:oMath>");
	});

	test("a sum or an integral takes its limits, and what follows up to the next + or = as its body", () => {
		expect(shape(ommlBlock("\\sum_{i=1}^n i^2 = 1"))).toBe(
			`<m:oMathPara><m:oMath><m:nary><m:naryPr><m:chr m:val="∑"/><m:limLoc m:val="undOvr"/></m:naryPr><m:sub>[i][=][1]</m:sub><m:sup>[n]</m:sup><m:e><m:sSup><m:e>[i]</m:e><m:sup>[2]</m:sup></m:sSup></m:e></m:nary>[=][1]</m:oMath></m:oMathPara>`,
		);
		expect(inline("\\int_0^1 f")).toBe(`<m:oMath><m:nary><m:naryPr><m:chr m:val="∫"/><m:limLoc m:val="subSup"/></m:naryPr><m:sub>[0]</m:sub><m:sup>[1]</m:sup><m:e>[f]</m:e></m:nary></m:oMath>`);
		expect(inline("\\prod x")).toBe(`<m:oMath><m:nary><m:naryPr><m:chr m:val="∏"/><m:limLoc m:val="subSup"/><m:subHide m:val="1"/><m:supHide m:val="1"/></m:naryPr><m:sub/><m:sup/><m:e>[x]</m:e></m:nary></m:oMath>`);
	});

	test("limits, accents, bars and braces over or under", () => {
		expect(shape(ommlBlock("\\lim_{x\\to 0} x"))).toBe("<m:oMathPara><m:oMath><m:limLow><m:e>[lim|sty=p]</m:e><m:lim>[x][→][0]</m:lim></m:limLow>[x]</m:oMath></m:oMathPara>");
		expect(inline("\\hat{x}")).toBe(`<m:oMath><m:acc><m:accPr><m:chr m:val="\u0302"/></m:accPr><m:e>[x]</m:e></m:acc></m:oMath>`);
		expect(inline("\\vec{v}")).toBe(`<m:oMath><m:acc><m:accPr><m:chr m:val="\u20d7"/></m:accPr><m:e>[v]</m:e></m:acc></m:oMath>`);
		expect(inline("\\overline{AB}")).toBe(`<m:oMath><m:bar><m:barPr><m:pos m:val="top"/></m:barPr><m:e>[A][B]</m:e></m:bar></m:oMath>`);
		expect(inline("\\underline{x}")).toBe(`<m:oMath><m:bar><m:barPr><m:pos m:val="bot"/></m:barPr><m:e>[x]</m:e></m:bar></m:oMath>`);
		expect(inline("\\overbrace{x}^{n}")).toBe(`<m:oMath><m:limUpp><m:e><m:groupChr><m:groupChrPr><m:chr m:val="⏞"/><m:pos m:val="top"/><m:vertJc m:val="bot"/></m:groupChrPr><m:e>[x]</m:e></m:groupChr></m:e><m:lim>[n]</m:lim></m:limUpp></m:oMath>`);
	});

	test("brackets from \\left and \\right, an empty side included; \\big ones stay plain", () => {
		expect(inline("a \\left( b \\right) c")).toBe(`<m:oMath>[a]<m:d><m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/></m:dPr><m:e>[b]</m:e></m:d>[c]</m:oMath>`);
		expect(inline("\\left. x \\right|")).toBe(`<m:oMath><m:d><m:dPr><m:begChr m:val=""/><m:endChr m:val="∣"/></m:dPr><m:e>[x]</m:e></m:d></m:oMath>`);
		expect(inline("\\bigl( x \\bigr) + 1")).toBe("<m:oMath>[(][x][)][+][1]</m:oMath>");
	});

	test("matrices and cases", () => {
		expect(inline("\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}")).toBe(
			`<m:oMath><m:d><m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/></m:dPr><m:e><m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="center"/></m:mcPr></m:mc><m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs></m:mPr><m:mr><m:e>[a]</m:e><m:e>[b]</m:e></m:mr><m:mr><m:e>[c]</m:e><m:e>[d]</m:e></m:mr></m:m></m:e></m:d></m:oMath>`,
		);
		const cases = inline("\\begin{cases}1 & x>0\\\\0&\\text{else}\\end{cases}");
		expect(cases).toContain(`<m:begChr m:val="{"/><m:endChr m:val=""/>`);
		expect(cases).toContain(`<m:mcJc m:val="left"/>`);
		expect(cases).toContain("<m:mr><m:e>[0]</m:e><m:e>[else|text]</m:e></m:mr>");
	});

	test("a line break in a block starts a new line of the block; inline it has no equation", () => {
		expect(shape(ommlBlock("a \\\\ b"))).toBe("<m:oMathPara><m:oMath>[a]</m:oMath><m:oMath>[b]</m:oMath></m:oMathPara>");
		expect(ommlInline("a \\\\ b")).toBeNull();
	});

	test("what has no equation gives null: TeX that does not read, MathML not covered, nothing at all", () => {
		expect(ommlInline("\\frac{1")).toBeNull();
		expect(ommlInline("\\cancel{x}")).toBeNull();
		expect(ommlBlock("  ")).toBeNull();
	});

	test("text is escaped for XML", () => {
		const omml = ommlInline("a < b \\text{\\&c}");
		expect(omml).toContain(`<m:t xml:space="preserve">&lt;</m:t>`);
		expect(omml).toContain(`<m:t xml:space="preserve">&amp;c</m:t>`);
	});

	test("KaTeX's MathML is read with its entities", () => {
		const math = parseMathml(`<span class="katex"><math xmlns="x"><mi mathvariant="normal">&amp;&#x27;&#8747;</mi><mspace width="1em"/></math></span>`);
		expect(math?.kids).toEqual([{ name: "mi", attrs: { mathvariant: "normal" }, kids: ["&'∫"] }, { name: "mspace", attrs: { width: "1em" }, kids: [] }]);
	});
});
