/**
 * Context is files: a doc given to a turn is its file and the files of everything it references, followed all the way
 * (a prototype it places, the upload and the doc a comment on that prototype attaches), each with what pulled it in.
 * Given as a thing or as its path, the plan is the same; a sheet the sender may not open gives nothing of itself.
 */
import { describe, expect, test } from "bun:test";
import { addBlock, addDoc, docFilePrefix, pageFragment, placeInDoc } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import type { ContextPlan } from "@yard/shared/entity";
import * as Y from "yjs";
import { contextOf, one } from "./context-testing.ts";

/** The workspace's document: a doc "Plan" that places a prototype, whose open comment attaches an upload and the doc "Brand". */
function workspace() {
	const doc = new Y.Doc();
	const brand = addDoc(doc, { title: "Brand" });
	applyMarkdownToFragment(pageFragment(doc, brand.id), "Colours and type.\n", "test");
	const proto = addBlock(doc, {
		type: "prototype",
		x: 0,
		y: 0,
		title: "Login",
		dir: "prototypes/login",
		round: 2,
		screens: [{ id: "form", name: "Form", page: "prototypes/login/round-2/form.html", image: "prototypes/login/round-2/shots/form.png" }],
		comments: [{ id: "c1", screen: "form", text: "Bigger button", author: "Ana", at: "2026-10-01T10:00:00.000Z", x: 0.4, y: 0.7, attachments: [{ kind: "file", path: "uploads/ref.png", name: "ref.png" }, { kind: "doc", id: brand.id, name: "Brand" }] }],
		filed: true,
	});
	const plan = addDoc(doc, { title: "Plan" });
	applyMarkdownToFragment(pageFragment(doc, plan.id), "What we build.\n\n## Screens\n\nThe login:\n", "test");
	placeInDoc(doc, plan.id, [proto.id], { afterHeading: "Screens" });
	return { doc, brand, plan, proto };
}

const paths = (plan: ContextPlan) => plan.files.map((f) => `${f.path} ← ${f.via?.id ?? "given"}`);

describe("a doc given as context, as files", () => {
	test("the doc, the prototype it places (manifest, pages, pictures, its metadata with the comment), the comment's upload and the doc it attaches", async () => {
		const { doc, brand, plan, proto } = workspace();
		const { plan: got, context } = await contextOf(one(doc), { extra: [{ kind: "doc", id: plan.id, scope: { sheetId: null } }] });
		const planFile = `docs/${docFilePrefix(plan.id)}-plan.md`;
		const brandFile = `docs/${docFilePrefix(brand.id)}-brand.md`;
		expect(paths(got)).toEqual([
			`${planFile} ← given`,
			`prototypes/login/prototype.json ← ${plan.id}`,
			`prototypes/login/round-2/form.html ← ${plan.id}`,
			`prototypes/login/round-2/shots/form.png ← ${plan.id}`,
			`prototypes/login/round-2/assets/ ← ${plan.id}`,
			`.yard/canvas/${proto.id}.json ← ${plan.id}`,
			`uploads/ref.png ← ${proto.id}`,
			`${brandFile} ← ${proto.id}`,
		]);
		// The comment itself, with its pin and attachments, is in the prototype's metadata file, which the manifest names.
		expect(context.lines[1]).toContain("1 open comment: the comments with their replies, pins and attachments, and the change log, are in its metadata file");
		expect(context.lines).toEqual([
			`- DOC “Plan” [doc ${plan.id}] — ${planFile}`,
			expect.stringMatching(new RegExp(`^  - PROTOTYPE “Login” \\[block ${proto.id}\\] — prototypes/login/prototype.json`)),
			"    - FILE “ref.png” — uploads/ref.png",
			`    - DOC “Brand” [doc ${brand.id}] — ${brandFile}`,
		]);
	});

	test("the same doc given by its path is the same plan", async () => {
		const { doc, plan } = workspace();
		const byThing = (await contextOf(one(doc), { extra: [{ kind: "doc", id: plan.id, scope: { sheetId: null } }] })).plan;
		const byPath = (await contextOf(one(doc), { paths: [`docs/${docFilePrefix(plan.id)}-plan.md`] })).plan;
		expect(paths(byPath)).toEqual(paths(byThing));
		expect(byPath.items.map((i) => i.ref.id)).toEqual(byThing.items.map((i) => i.ref.id));
	});

	test("a prototype's page given by its path is the prototype", async () => {
		const { doc, proto } = workspace();
		const { plan } = await contextOf(one(doc), { paths: ["prototypes/login/round-2/form.html"] });
		expect(plan.items[0]?.ref).toMatchObject({ kind: "block", id: proto.id });
	});

	test("a doc on a sheet the sender may not open is left out with its reason, and none of its files are in the plan", async () => {
		const closed = "sht_closedclosedclosedclosedcl";
		const theirs = new Y.Doc();
		const secret = addDoc(theirs, { title: "Salaries" });
		applyMarkdownToFragment(pageFragment(theirs, secret.id), "Numbers.\n", "test");
		// The sheet exists, but the host may not open it for this person: it is not in what `open` returns.
		const { plan, context } = await contextOf(one(new Y.Doc()), { extra: [{ kind: "doc", id: secret.id, scope: { sheetId: closed } }] });
		expect(plan.files).toEqual([]);
		expect(plan.leftOut).toEqual([{ ref: { kind: "doc", id: secret.id, scope: { sheetId: closed } }, reason: "no access" }]);
		expect(context.lines).toEqual([`- not given: ${secret.id} [doc ${secret.id}] — on a tab the person who sent this may not open: say so if it matters, do not look for it`]);
		expect(JSON.stringify(context)).not.toContain("Salaries");
	});
});
