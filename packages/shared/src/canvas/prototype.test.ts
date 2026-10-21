import { describe, expect, test } from "bun:test";
import { PrototypeComment } from "./model.ts";
import {
	changeLogLines,
	CHANGE_LOG_RULE,
	NO_LOG_RULE,
	commentState,
	manifestView,
	newestComment,
	parseManifest,
	pendingComments,
	prototypeBrief,
	prototypeRefineMessage,
	prototypePrefsText,
	prototypeRequestMessage,
	prototypeSlug,
	prototypeSpecMarkdown,
	refinable,
	roundArrived,
	sendForRefine,
	splitContextIds,
	usedFor,
} from "./prototype.ts";

const manifest = (change: (m: Record<string, unknown>) => void = () => {}) => {
	const m: Record<string, unknown> = {
		title: "Bulk select",
		rounds: [
			{
				round: 1,
				screens: [
					{ id: "today", name: "The page today", image: "round-1/shots/today.png", capture: true },
					{ id: "bulk-bar", name: "Bulk bar", page: "round-1/bulk-bar.html", image: "round-1/shots/bulk-bar.png", phone: "round-1/shots/bulk-bar-phone.png" },
				],
			},
		],
		sources: { files: ["repos/atlas/src/routes/assets/+page.svelte"], urls: ["https://app.northport.dev/assets"], blocks: ["blk_note"] },
	};
	change(m);
	return JSON.stringify(m);
};

describe("the prototype manifest", () => {
	test("reads title, rounds, screens and sources, and the block gets paths from the canvas's directory", () => {
		const parsed = parseManifest(manifest());
		if (!parsed.ok) throw new Error(parsed.error);
		const view = manifestView(parsed.manifest, "prototypes/bulk-select");
		expect(view).toMatchObject({ title: "Bulk select", round: 1, rounds: [] });
		expect(view.screens).toEqual([
			{ id: "today", name: "The page today", page: "", image: "prototypes/bulk-select/round-1/shots/today.png", capture: true },
			{ id: "bulk-bar", name: "Bulk bar", page: "prototypes/bulk-select/round-1/bulk-bar.html", image: "prototypes/bulk-select/round-1/shots/bulk-bar.png", phone: "prototypes/bulk-select/round-1/shots/bulk-bar-phone.png" },
		]);
		expect(view.sources).toEqual(["repos/atlas/src/routes/assets/+page.svelte", "https://app.northport.dev/assets", "block:blk_note"]);
		expect(view.files).toContain("prototypes/bulk-select/round-1/bulk-bar.html");
		expect(view.files).not.toContain("");
	});

	test("the highest round is the current one; earlier rounds stay listed", () => {
		const parsed = parseManifest(manifest((m) => (m.rounds as unknown[]).unshift({ round: 2, screens: [{ id: "bulk-bar", name: "Bulk bar", page: "round-2/bulk-bar.html", image: "round-2/shots/bulk-bar.png" }] })));
		if (!parsed.ok) throw new Error(parsed.error);
		const view = manifestView(parsed.manifest, "prototypes/x");
		expect(view.round).toBe(2);
		expect(view.screens.map((s) => s.page)).toEqual(["prototypes/x/round-2/bulk-bar.html"]);
		expect(view.rounds.map((r) => r.round)).toEqual([1]);
	});

	test("refuses what a block could not show safely, and says which field", () => {
		const bad = (change: (m: Record<string, unknown>) => void) => {
			const parsed = parseManifest(manifest(change));
			return parsed.ok ? "ok" : parsed.error;
		};
		const first = (m: Record<string, unknown>) => (m.rounds as { screens: Record<string, unknown>[] }[])[0]!.screens;
		expect(parseManifest("{").ok).toBe(false);
		expect(bad((m) => (m.title = ""))).toContain("title");
		expect(bad((m) => (m.rounds = []))).toContain("rounds");
		// A path that leaves the folder, or is absolute.
		expect(bad((m) => (first(m)[1]!.page = "../../repos/secret.html"))).toContain("page");
		expect(bad((m) => (first(m)[1]!.image = "/etc/passwd.png"))).toContain("image");
		// A page of another round, a picture that is not one, a mock without its page.
		expect(bad((m) => (first(m)[1]!.page = "round-2/bulk-bar.html"))).toContain("not in round-1/");
		expect(bad((m) => (first(m)[1]!.image = "round-1/shots/bulk-bar.svg"))).toContain("image");
		expect(bad((m) => delete first(m)[1]!.page)).toContain("needs its page");
		expect(bad((m) => first(m).push({ ...first(m)[1]! }))).toContain("listed twice");
		expect(bad((m) => (m.rounds as unknown[]).push((m.rounds as unknown[])[0]))).toContain("round 1 is listed twice");
		// Sources may be left out.
		expect(bad((m) => delete m.sources)).toBe("ok");
	});

	test("a folder name from a title", () => {
		expect(prototypeSlug("Bulk select in the asset library!")).toBe("bulk-select-in-the-asset-library");
		expect(prototypeSlug("Żółć")).toBe("zo-c");
		expect(prototypeSlug("???")).toBe("prototype");
	});
});

const comment = (id: string, screen: string, extra: Partial<PrototypeComment> = {}): PrototypeComment => ({ id, screen, text: `Comment ${id}`, author: "Alex", authorId: "usr_1", at: `2026-10-0${id.length}T10:00:00.000Z`, ...extra });

describe("the life of a comment", () => {
	test("open, then sent with a refine, then used when the round is in", () => {
		const start = [comment("a", "delete"), comment("bb", "undo")];
		expect(start.map(commentState)).toEqual(["open", "open"]);
		expect(refinable(start)).toHaveLength(2);

		const { comments: sent, sent: list } = sendForRefine(start, 1);
		expect(list.map((c) => c.id)).toEqual(["a", "bb"]);
		expect(sent.map((c) => [commentState(c), c.sentForRound])).toEqual([
			["sent", 2],
			["sent", 2],
		]);
		// Still asked for, so still counted on the screen; but nothing is left for a second refine while the round is made.
		expect(pendingComments(sent, "delete")).toHaveLength(1);
		expect(refinable(sent, true)).toHaveLength(0);

		// A comment written while the agent works has no round: it stays open when the round arrives.
		const meanwhile = [...sent, comment("ccc", "delete")];
		const arrived = roundArrived(meanwhile, 1, 2);
		expect(arrived.map((c) => [c.id, commentState(c), c.usedInRound, c.sentForRound])).toEqual([
			["a", "used", 2, undefined],
			["bb", "used", 2, undefined],
			["ccc", "open", undefined, undefined],
		]);
		// Used comments are not counted and not sent again; they are that round's history.
		expect(pendingComments(arrived).map((c) => c.id)).toEqual(["ccc"]);
		expect(sendForRefine(arrived, 2).sent.map((c) => c.id)).toEqual(["ccc"]);
		expect(usedFor(arrived, 2, "delete").map((c) => c.id)).toEqual(["a"]);
		expect(usedFor(arrived, 3)).toEqual([]);
	});

	test("the same round handed in again changes nothing, and a refine that never produced a round can be sent again", () => {
		const sent = sendForRefine([comment("a", "delete")], 1).comments;
		expect(roundArrived(sent, 1, 1)).toEqual(sent);
		// The agent stopped: not working, so the sent comment counts for the next "Refine".
		expect(refinable(sent).map((c) => c.id)).toEqual(["a"]);
		expect(sendForRefine(sent, 1).sent).toHaveLength(1);
	});

	test("the newest pending comment on a screen is what the gallery quotes", () => {
		const list = [comment("a", "delete"), comment("bb", "delete"), comment("ccc", "delete", { usedInRound: 2 })];
		expect(newestComment(list, "delete")?.id).toBe("bb");
		expect(newestComment(list, "undo")).toBeNull();
	});
});

describe("screens as chat context", () => {
	test("`<block>#<screen>` ids name screens of one block; the block picked whole wins", () => {
		const split = splitContextIds(["blk_note", "blk_p#delete", "blk_p#undo", "blk_q#a", "blk_q"]);
		expect(split.ids).toEqual(["blk_note", "blk_p", "blk_q"]);
		expect([...split.screens.get("blk_p")!]).toEqual(["delete", "undo"]);
		expect(split.screens.has("blk_q")).toBe(false);
	});
});

describe("texts made from a prototype", () => {
	const screens = [
		{ id: "today", name: "The page today", page: "", image: "prototypes/x/round-2/shots/today.png" },
		{ id: "delete", name: "Delete", page: "prototypes/x/round-2/delete.html", image: "prototypes/x/round-2/shots/delete.png" },
		{ id: "undo", name: "Undo", page: "prototypes/x/round-2/undo.html", image: "prototypes/x/round-2/shots/undo.png" },
	];
	const comments = [{ screen: "delete", text: 'Say how many assets,\nnot "these items".', author: "Alex" }];

	test("the request names what to mock, the page it starts from, the blocks and the phone size", () => {
		const text = prototypeRequestMessage({ what: "Bulk select in the asset library", from: "app.northport.dev/assets", phone: true, blocks: ["Support thread #4471"] });
		expect(text.startsWith("Make a prototype: Bulk select in the asset library")).toBe(true);
		expect(text).toContain("Start from this page: app.northport.dev/assets");
		expect(text).toContain("“Support thread #4471”");
		expect(text).toContain("390x844");
		expect(text).not.toContain("No context was given");
	});

	test("a request with no blocks, no page and no attachments says it has no context, so the agent asks first", () => {
		expect(prototypeRequestMessage({ what: "A banner" })).toBe("Make a prototype: A banner\n\nNo context was given: no linked blocks, no page to start from and no attachments.");
		expect(prototypeRequestMessage({ what: "A banner", attachments: 1 })).toBe("Make a prototype: A banner");
		expect(prototypeRequestMessage({ what: "A banner", from: "app.northport.dev" })).not.toContain("No context");
		expect(prototypeRequestMessage({ what: "A banner", blocks: ["Brief"] })).not.toContain("No context");
	});

	test("the run's preferences add one line, and nothing when none were chosen", () => {
		expect(prototypePrefsText({ kind: "web", directions: 2, look: "product", also: ["empty", "errors"] })).toBe("For this run: Kind: Web app. Directions: two. Look: product styles. Also show: empty states, errors.");
		expect(prototypePrefsText({ look: "wireframe" })).toBe("For this run: Look: wireframe.");
		expect(prototypePrefsText({})).toBe("");
		expect(prototypePrefsText({ also: [] })).toBe("");
		expect(prototypePrefsText(undefined)).toBe("");
		expect(prototypeRequestMessage({ what: "A banner", attachments: 1 }, {})).toBe("Make a prototype: A banner");
		expect(prototypeRequestMessage({ what: "A banner", attachments: 1 }, { kind: "landing", directions: 3 })).toBe("Make a prototype: A banner\n\nFor this run: Kind: Landing page. Directions: three.");
	});

	test("the refine message lists every comment under its screen and page, and the screens to copy", () => {
		const text = prototypeRefineMessage({ title: "Bulk select", dir: "prototypes/x", round: 2, screens, comments });
		expect(text).toContain("make round 3 in prototypes/x/round-3/ from 1 comment on round 2");
		expect(text).toContain("Screen “Delete” (id delete, page prototypes/x/round-2/delete.html):");
		expect(text).toContain('- Say how many assets, not "these items". (Alex)');
		expect(text).toContain("Without a comment, to copy unchanged: The page today, Undo. Except: when a comment changes something these screens show too (the brand name, the navigation");
		expect(text).toContain("make the same change on them, render them again");
	});

	test("the refine message takes the overall comment and sketches, nests replies, places pins, and leaves out screens not kept", () => {
		const kept = [screens[0]!, { ...screens[1]!, kept: true }, { ...screens[2]!, kept: false }];
		const list = [
			{ id: "c1", screen: "delete", text: "Say how many.", author: "Alex", x: 0.16, y: 0.3 },
			{ id: "c2", screen: "delete", text: "Moving the count into the title.", author: "Agent", agent: true, replyTo: "c1" },
			{ id: "c3", screen: "undo", text: "Undo is gone?", author: "Alex" },
		];
		const text = prototypeRefineMessage({ title: "Bulk select", dir: "prototypes/x", round: 2, screens: kept, comments: list, overall: "Lighter overall.\nLess chrome.", attachments: ["uploads/sketch.png"] });
		expect(text).toContain("from 2 comments and an overall comment on round 2");
		expect(text).toContain("Overall comment:\n> Lighter overall.\n> Less chrome.");
		expect(text).toContain("Attached sketch, to look at before you start: uploads/sketch.png.");
		expect(text).toContain("- Say how many. (Alex) [pin at 16% across, 30% down]\n  - Agent's reply: Moving the count into the title. (Agent)");
		expect(text).not.toContain("Undo is gone?");
		expect(text).toContain("Without a comment, to copy unchanged: The page today.");
		expect(text).toContain("Not kept, so left out of round 3 (do not copy, rework or render it): Undo.");
		expect(prototypeRefineMessage({ title: "T", dir: "prototypes/x", round: 1, screens: [], comments: [], overall: "More air." })).toContain("from an overall comment on round 1");
	});

	test("a comment's attachments go with it to the agent, and a list with an unsafe path is dropped, not the comment", () => {
		const attachments = [
			{ kind: "file" as const, path: "uploads/flow.pdf", name: "flow.pdf" },
			{ kind: "doc" as const, id: "doc_launch1", name: "Launch" },
			{ kind: "block" as const, id: "blk_note", sheetId: null, name: "Pricing note" },
		];
		const text = prototypeRefineMessage({ title: "T", dir: "prototypes/x", round: 2, screens, comments: [{ id: "c1", screen: "delete", text: "Like this.", author: "Alex", attachments }] });
		expect(text).toContain("- Like this. (Alex) — attached: file uploads/flow.pdf, doc “Launch” (doc_launch1), block “Pricing note” (blk_note)");
		const parsed = PrototypeComment.parse({ id: "c2", screen: "delete", text: "Hi", at: "2026-10-21T10:00:00.000Z", attachments: [{ kind: "file", path: "../etc/passwd" }] });
		expect(parsed.text).toBe("Hi");
		expect(parsed.attachments).toBeUndefined();
		expect(PrototypeComment.parse({ id: "c3", screen: "delete", text: "Hi", at: "2026-10-21T10:00:00.000Z", attachments }).attachments).toHaveLength(3);
	});

	test("the spec starts with the screens as pictures, each with its open comments, and names the folder", () => {
		const text = prototypeSpecMarkdown({ title: "Bulk select", dir: "prototypes/x", round: 2, screens, comments });
		expect(text.startsWith("# Bulk select\n")).toBe(true);
		expect(text).toContain("`prototypes/x/round-2/`");
		expect(text).toContain("![Delete](prototypes/x/round-2/shots/delete.png)");
		expect(text).toContain("Still to change:\n\n- Say how many assets");
		expect(text).toContain("- [ ] Undo works as its screen shows");
	});

	test("a project's first instructions say where the pages are and list the open comments per screen", () => {
		const text = prototypeBrief({ title: "Bulk select", dir: "prototypes/x", round: 2, screens, comments });
		expect(text).toContain("prototypes/x/round-2/");
		expect(text).toContain("Changes still to make");
		expect(text).toContain("- Delete (prototypes/x/round-2/delete.html): Say how many assets");
		expect(prototypeBrief({ title: "Bulk select", dir: "prototypes/x", round: 2, screens, comments: [] })).not.toContain("Changes still to make");
		expect(prototypeBrief({ title: "", dir: "", round: 0, screens: [], comments: [] })).toBe("");
	});
});

describe("the change log", () => {
	const log = { changed: [{ what: "Bulk bar", why: "Act on many assets", screens: ["bulk-bar"] }], untouched: [{ what: "Chat list", note: "placeholder only" }] };
	const withLog = (changes: unknown) => manifest((m) => ((m.rounds as { changes?: unknown }[])[0]!.changes = changes));

	test("a round may carry one; a manifest without one still validates", () => {
		expect(parseManifest(manifest()).ok).toBe(true);
		const parsed = parseManifest(withLog(log));
		if (!parsed.ok) throw new Error(parsed.error);
		expect(manifestView(parsed.manifest, "prototypes/x").changes).toEqual(log);
	});

	test("a screen id that is not in the round is rejected, naming the field", () => {
		const parsed = parseManifest(withLog({ changed: [{ what: "x", why: "y", screens: ["nope"] }], untouched: [] }));
		expect(parsed.ok).toBe(false);
		if (!parsed.ok) expect(parsed.error).toContain("rounds.0.changes.changed.0.screens.0");
	});

	test("the view has earlier rounds' logs, and an empty one where none was written", () => {
		const parsed = parseManifest(manifest((m) => { (m.rounds as unknown[]).push({ round: 2, screens: [{ id: "bulk-bar", name: "Bulk bar", page: "round-2/bulk-bar.html", image: "round-2/shots/bulk-bar.png" }] }); (m.rounds as { changes?: unknown }[])[0]!.changes = log; }));
		if (!parsed.ok) throw new Error(parsed.error);
		const view = manifestView(parsed.manifest, "prototypes/x");
		expect(view.changes).toEqual({ changed: [], untouched: [] });
		expect(view.rounds[0]!.changes).toEqual(log);
	});

	test("brief, spec and refine message carry the log and the rule; without a log the rule is still there", () => {
		const screens = [{ id: "bulk-bar", name: "Bulk bar", page: "p/bulk-bar.html", image: "p/shots/bulk-bar.png" }];
		const input = { title: "T", dir: "prototypes/x", round: 2, screens, comments: [] };
		for (const text of [prototypeBrief({ ...input, changes: log }), prototypeSpecMarkdown({ ...input, changes: log }), prototypeRefineMessage({ ...input, changes: log })]) {
			expect(text).toContain("Bulk bar — why: Act on many assets");
			expect(text).toContain("Chat list — placeholder only");
			expect(text).toContain(CHANGE_LOG_RULE);
		}
		for (const text of [prototypeBrief(input), prototypeSpecMarkdown(input), prototypeRefineMessage(input)]) expect(text).toContain(NO_LOG_RULE);
		expect(changeLogLines(undefined)).toEqual([NO_LOG_RULE]);
	});
});
