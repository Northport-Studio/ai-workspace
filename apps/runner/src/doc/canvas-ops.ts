import { addBlock, Block, type BlockOf, blocksMap, boxOf, clampSize, codeHeightFor, connectBlocks, DEFAULT_WIDTH, fileBlocks, folderCounts, getBlock, hasNoteText, heightOf, isMonitorBlock, keepsDocs, manifestView, monitorBlockTypeOf, monitorIdOf, moveBlocks, moveOutOfContext, nearestFreeSpot, NOTE_MAX_HEIGHT, NoteFile, noteFilePath, noteFragmentName, noteHeightFor, noteSizeFor, overlapsAny, parseManifest, placeInDoc, PROTOTYPE_MANIFEST, PROTOTYPE_MANIFEST_MAX_BYTES, PrototypeScreen, readBlocks, readDocs, readSettings, roundArrived, specSummary, spotBeside, updateBlock } from "@yard/shared/canvas";
import { applyMarkdownToFragment, isRepoSlug, titleFromMarkdown } from "@yard/shared/doc";
import { mimeFor } from "@yard/shared";
import { safeList, safeRead, safeReadFrom, safeReadText, safeRemove, safeWrite } from "../fs/safe.ts";
import { log } from "../log.ts";
import { CANVAS_REQUEST_DIR, CanvasRequest, type CanvasResult, RequestName } from "./canvas-requests.ts";
import { type CanvasDoc, type DocStoreDeps, filesDir, hash, measure, place, placed } from "./canvas-doc.ts";
import { docFiles } from "./docs-files.ts";

/** Below this much space to a neighbour, a block an agent resized is moved clear of it. */
const MIN_GAP = 20;
/** The largest file `yard-canvas spec` copies into a block, in characters. Separate from the prototype manifest's limit. */
const SPEC_MAX_CHARS = 400_000;
/** A size in bytes as people read it: `4.3 MB`, `512 KB`. */
const sizeLabel = (bytes: number) => (bytes >= 1024 * 1024 ? `${Number((bytes / 1024 / 1024).toFixed(1))} MB` : `${Math.ceil(bytes / 1024)} KB`);

/** What an agent asks of a canvas from inside its box (`yard-canvas …`), and prototype blocks following their manifests. */
export class CanvasRequests {
	constructor(private readonly deps: Pick<DocStoreDeps, "chown" | "dirFor">) {}

	/** `yard-canvas extract …` from inside the box: a read-only code block beside its repo block, as "Extract to canvas" makes. */
	apply(entry: CanvasDoc): void {
		const { dir } = entry;
		for (const name of safeList(dir, CANVAS_REQUEST_DIR)) {
			if (!RequestName.test(name) || name.endsWith(".result.json")) continue;
			const rel = `${CANVAS_REQUEST_DIR}/${name}`;
			const raw = safeReadText(dir, rel);
			safeRemove(dir, rel);
			const result = this.request(entry, raw);
			try {
				this.deps.chown(safeWrite(dir, rel.replace(/\.json$/, ".result.json"), JSON.stringify(result)), entry.account);
			} catch (err) {
				log.warn("canvas_request_result_failed", { doc: entry.id, error: String(err) });
			}
			if (!result.ok) log.info("canvas_request_refused", { doc: entry.id, error: result.error });
		}
	}

	/** One request from the box: checked, then carried out. */
	private request(entry: CanvasDoc, raw: string | null): CanvasResult {
		let parsed: unknown;
		try {
			parsed = JSON.parse(raw ?? "");
		} catch {
			return { ok: false, error: "not a valid request" };
		}
		const req = CanvasRequest.safeParse(parsed);
		if (!req.success) return { ok: false, error: "not a valid request" };
		// A document that keeps docs has no canvas to place blocks on: those requests are refused there (a project's canvas keeps them).
		const docs = !entry.ref.container && keepsDocs(entry.doc);
		if (docs && (req.data.op === "size" || req.data.op === "move")) return { ok: false, error: "the docs have no canvas: use file/place" };
		if (!docs && (req.data.op === "file" || req.data.op === "place" || req.data.op === "docs")) return { ok: false, error: entry.ref.container ? "a project's canvas has no docs: file and place are for the workspace's docs" : "this document has no docs yet: file and place work once it has" };
		switch (req.data.op) {
			case "extract":
				return this.extract(entry, req.data);
			case "size":
				return this.size(entry, req.data);
			case "move":
				return this.move(entry, req.data);
			case "monitor":
				return this.monitor(entry, req.data);
			case "goal":
				return this.goal(entry, req.data);
			case "spec":
				return this.spec(entry, req.data);
			case "prototype":
				return this.prototype(entry, req.data);
			case "file":
				return this.file(entry, req.data);
			case "place":
				return this.placeBlock(entry, req.data);
			case "docs":
				return this.listDocs(entry);
		}
	}

	/**
	 * `yard-canvas file <path|block> --folder <folder>`: the block goes into that folder of the library and out
	 * of Uploads. A path that is no block yet becomes one, made by the agent: a note for `canvas/<name>.md` (in this
	 * document's directory), an image for a picture and a file for anything else (under the workspace home).
	 */
	private file(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "file" }>): CanvasResult {
		const { doc } = entry;
		let block = this.target(readBlocks(doc), req.target);
		// A path (a block id never holds a slash) that no block shows yet.
		if (!block && req.target.includes("/")) {
			const made = this.blockForPath(entry, req.target);
			if ("error" in made) return { ok: false, error: made.error };
			block = made.block;
		}
		if (!block) return { ok: false, error: `nothing in this library is ${req.target}` };
		if (block.type === "container" || block.type === "setup" || block.type === "chatlog") return { ok: false, error: `${req.target} cannot be filed` };
		const done = fileBlocks(doc, [block.id], req.folder, "file");
		if (!done.length) return { ok: false, error: `${req.folder} is not a folder name` };
		return { ok: true, blockId: block.id, folder: req.folder };
	}

	/** A block for a file the agent wrote: a note for a note file of this document, an image or a file for one under the workspace home. */
	private blockForPath(entry: CanvasDoc, path: string): { block: Block } | { error: string } {
		const { doc, dir } = entry;
		const cameFrom = { via: "agent" as const };
		if (NoteFile.safeParse(path).success) {
			const text = safeReadText(dir, path);
			if (text === null) return { error: `${path} is not a file here` };
			const size = noteSizeFor(text);
			const spot = place(entry, size.w, size.h ?? noteHeightFor(text, size.w));
			const block = addBlock(doc, { type: "note", x: spot.x, y: spot.y, ...size, title: titleFromMarkdown(text, ""), file: path, by: "Agent", cameFrom } as Parameters<typeof addBlock>[1], "file");
			entry.files.set(path, hash(text));
			entry.texts.set(path, text);
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), text, "file");
			return { block };
		}
		const files = filesDir(this.deps, entry);
		const found = safeReadFrom(files, path, 0, 1);
		if (!found) return { error: `${path} is not a file in the workspace` };
		const name = path.split("/").pop()!;
		const image = mimeFor(name).startsWith("image/");
		const w = DEFAULT_WIDTH[image ? "image" : "file"];
		const spot = place(entry, w, heightOf({ type: image ? "image" : "file", x: 0, y: 0, w } as Block));
		const block = addBlock(doc, (image ? { type: "image", x: spot.x, y: spot.y, w, title: name, file: path, by: "Agent", cameFrom } : { type: "file", x: spot.x, y: spot.y, w, title: name, file: path, size: found.size, mime: mimeFor(name), by: "Agent", cameFrom }) as Parameters<typeof addBlock>[1], "file");
		return { block };
	}

	/** `yard-canvas place <block> --doc <doc> [--after "<heading>"]`: the block shown in that doc, at its end or at the end of a section. */
	private placeBlock(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "place" }>): CanvasResult {
		const { doc } = entry;
		const block = this.target(readBlocks(doc), req.target);
		if (!block) return { ok: false, error: `nothing in this library is ${req.target} (file it first: yard-canvas file <path> --folder <folder>)` };
		const docs = readDocs(doc);
		const want = req.doc.trim().toLowerCase();
		const meta = docs.find((d) => d.id === req.doc) ?? docs.find((d) => (d.title || "Untitled").trim().toLowerCase() === want);
		if (!meta) return { ok: false, error: `no doc ${req.doc} here. There: ${docs.map((d) => `${d.title || "Untitled"} (${d.id})`).join(", ") || "none"}` };
		const placed = placeInDoc(doc, meta.id, [block.id], req.after ? { afterHeading: req.after } : "end", "file");
		if (!placed.length) return { ok: false, error: `${req.target} could not be placed` };
		return { ok: true, blockId: block.id, docId: meta.id };
	}

	/** `yard-canvas docs`: the docs with their files, and its folders with how many blocks each. */
	private listDocs(entry: CanvasDoc): CanvasResult {
		const docs = readDocs(entry.doc);
		const files = docFiles(docs);
		return { ok: true, blockId: "", docs: docs.map((d) => ({ id: d.id, title: d.title || "Untitled", file: files.get(d.id)! })), folders: folderCounts(readBlocks(entry.doc)) };
	}

	/**
	 * `yard-canvas prototype <dir>`: the prototype block of the folder `dir`, made or brought up to its manifest
	 * (`prototype.json`): title, the current round's screens, the earlier rounds, the sources. Every page and picture
	 * the manifest names must be there. When the round is a new one, the comments that were sent for it become its
	 * history (`roundArrived`); one written meanwhile stays open. Without `block`, the block that shows `dir` is the
	 * one, else the only block that has no prototype yet, else a new one. The block is connected to each `links` block and
	 * to the blocks the manifest says it was made from.
	 */
	private prototype(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "prototype" }>): CanvasResult {
		const { doc } = entry;
		const files = filesDir(this.deps, entry);
		const text = safeReadText(files, `${req.dir}/${PROTOTYPE_MANIFEST}`);
		if (text === null) return { ok: false, error: `${req.dir}/${PROTOTYPE_MANIFEST} is not a file here: write the manifest first` };
		// Measured before it is parsed: a manifest too large for the block is refused whatever it holds.
		const bytes = Buffer.byteLength(text, "utf8");
		if (bytes > PROTOTYPE_MANIFEST_MAX_BYTES)
			return { ok: false, error: `${req.dir}/${PROTOTYPE_MANIFEST} is ${sizeLabel(bytes)}, over the ${sizeLabel(PROTOTYPE_MANIFEST_MAX_BYTES)} limit: shorten the change logs of earlier rounds (why, note, areas) or drop rounds nobody looks at any more` };
		const parsed = parseManifest(text);
		if (!parsed.ok) return { ok: false, error: parsed.error };
		const view = manifestView(parsed.manifest, req.dir);
		// What a block shows becomes a file name on the way to a browser: checked like any path on a block.
		const screensOk = [view.screens, ...view.rounds.map((r) => r.screens)].every((list) => list.every((screen) => PrototypeScreen.safeParse(screen).success));
		if (!screensOk) return { ok: false, error: "a page or picture path in the manifest is not a path inside the prototype's folder" };
		const missing = view.files.filter((path) => safeRead(files, path, 1) === null);
		if (missing.length) return { ok: false, error: `missing: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ` and ${missing.length - 5} more` : ""}. Render every page (yard-shot) before running this` };

		const blocks = readBlocks(doc);
		const targets = [...req.links.map((link) => ({ link, block: this.target(blocks, link) })), ...parsed.manifest.sources.blocks.map((link) => ({ link, block: blocks.find((b) => b.id === link), soft: true }))];
		const unknown = targets.filter((t) => !t.block && !("soft" in t)).map((t) => t.link);
		if (unknown.length) return { ok: false, error: `nothing on this canvas is ${unknown.join(", ")}` };
		const named = req.block ? blocks.find((b) => b.id === req.block) : undefined;
		if (req.block && named?.type !== "prototype") return { ok: false, error: `${req.block} is not a prototype block on this canvas` };
		// Asked without `--block`: the block that shows the folder, else the one block still waiting for its prototype
		// (what "Prototype" put in the library), so the request it came from is filled instead of left empty beside a second.
		const waiting = blocks.filter((b) => b.type === "prototype" && !b.dir && b.screens.length === 0);
		const existing = (named ?? blocks.find((b) => b.type === "prototype" && b.dir === req.dir) ?? (waiting.length === 1 ? waiting[0] : undefined)) as BlockOf<"prototype"> | undefined;
		const measured = measure(entry);
		let block: Block | null;
		let used = 0;
		if (existing) {
			// Rounds the block knew that the manifest no longer lists stay viewable, the one it showed until now among them.
			const kept = [...existing.rounds, ...(existing.round >= 1 && existing.round < view.round ? [{ round: existing.round, screens: existing.screens, changes: existing.changes }] : [])];
			const rounds = [...new Map([...kept, ...view.rounds].filter((r) => r.round < view.round).map((r) => [r.round, r])).values()].sort((a, b) => a.round - b.round).slice(-50);
			const comments = roundArrived(existing.comments, existing.round, view.round);
			used = comments.filter((c, i) => c.usedInRound !== existing.comments[i]?.usedInRound).length;
			// Screens marked "Not kept" are left out of the next round, whatever its manifest lists; the same round keeps its marks.
			const notKept = new Set(existing.screens.filter((screen) => screen.kept === false).map((screen) => screen.id));
			const screens = view.round > existing.round ? view.screens.filter((screen) => !notKept.has(screen.id)) : view.screens.map((screen) => (notKept.has(screen.id) ? { ...screen, kept: false } : screen));
			block = updateBlock(doc, existing.id, { title: view.title, dir: req.dir, round: view.round, screens, rounds, changes: view.changes, sources: view.sources, comments } as Partial<Block>, "file");
			if (!block) return { ok: false, error: "the block could not take this manifest" };
		} else {
			const w = DEFAULT_WIDTH.prototype;
			const spot = place(entry, w, 220 + Math.ceil(view.screens.length / 3) * 160);
			block = addBlock(doc, { type: "prototype", x: spot.x, y: spot.y, w, title: view.title, dir: req.dir, round: view.round, screens: view.screens, rounds: view.rounds, changes: view.changes, sources: view.sources, by: "Agent" }, "file");
		}
		let connected = 0;
		for (const { block: about } of targets) if (about && about.id !== block.id && about.type !== "container" && connectBlocks(doc, block.id, about.id, { by: "Agent" }, "file")) connected++;
		this.trackPrototypes(files);
		return { ok: true, blockId: block.id, existing: !!existing, round: view.round, screens: view.screens.length, used, connected, ...placed(block, measured) };
	}

	/**
	 * Prototype blocks follow their folder's manifest: a round written to `prototype.json` without `yard-canvas
	 * prototype` (by hand, or by an agent that forgot it) is brought onto the block, as that command would, and the
	 * comments sent for it become its history (`roundArrived`), so Refine no longer offers them. Only a manifest whose
	 * round is past the block's is acted on; one that cannot be taken is left for the command to explain. Runs with
	 * every look at the files, and when a turn ends (`followPrototypes`).
	 */
	followManifests(entry: CanvasDoc): number {
		const files = filesDir(this.deps, entry);
		let moved = 0;
		for (const block of readBlocks(entry.doc)) {
			if (block.type !== "prototype" || !block.dir) continue;
			const text = safeReadText(files, `${block.dir}/${PROTOTYPE_MANIFEST}`);
			if (text === null) continue;
			const key = `manifest:${block.id}`;
			const digest = hash(text);
			if (entry.files.get(key) === digest) continue;
			entry.files.set(key, digest);
			// Too large for the block: it stays on its round, and the runner log says why (once per content of the file).
			const bytes = Buffer.byteLength(text, "utf8");
			if (bytes > PROTOTYPE_MANIFEST_MAX_BYTES) {
				log.warn("prototype_manifest_too_large", { doc: entry.id, block: block.id, dir: block.dir, bytes, limit: PROTOTYPE_MANIFEST_MAX_BYTES });
				continue;
			}
			const parsed = parseManifest(text);
			if (!parsed.ok || manifestView(parsed.manifest, block.dir).round <= block.round) continue;
			const result = this.prototype(entry, { op: "prototype", dir: block.dir, block: block.id, links: [] });
			if (result.ok) moved++;
			// Not ready (a picture still missing): looked at again once the folder changes.
			else entry.files.delete(key);
		}
		return moved;
	}

	/** A history repo made before prototypes existed learns to track `prototypes/`. */
	private trackPrototypes(dir: string): void {
		const current = safeReadText(dir, ".git/info/exclude");
		if (current === null || current.split("\n").includes("!/prototypes")) return;
		try {
			safeWrite(dir, ".git/info/exclude", `${current.replace(/\n*$/, "")}\n!/prototypes\n`);
		} catch (err) {
			log.warn("prototype_track_failed", { error: String(err) });
		}
	}

	/**
	 * `yard-canvas spec <file.md> [--link <block>]…`: a spec block with that file's text, connected to the blocks it is
	 * about. A file in `canvas/` is the block's own file from then on (a note block that already shows it becomes the
	 * spec, in its place); the text of any other file is copied. Asked again for the same file, it only adds connectors.
	 */
	private spec(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "spec" }>): CanvasResult {
		const { doc, dir } = entry;
		const text = safeReadText(dir, req.source);
		if (text === null) return { ok: false, error: `${req.source} is not a file here` };
		if (text.length > SPEC_MAX_CHARS) return { ok: false, error: `${req.source} is too large for a spec (400 KB at most)` };
		const blocks = readBlocks(doc);
		const targets = req.links.map((link) => ({ link, block: this.target(blocks, link) }));
		const missing = targets.filter((t) => !t.block).map((t) => t.link);
		if (missing.length) return { ok: false, error: `nothing on this canvas is ${missing.join(", ")} (a note written a moment ago appears within a few seconds)` };
		const own = NoteFile.safeParse(req.source).success;
		const shown = own ? blocks.find((b) => hasNoteText(b) && noteFilePath(b) === req.source) : undefined;
		const measured = measure(entry);
		const title = specSummary(text).title;
		let block: Block | null;
		let existing = false;
		if (shown?.type === "spec") {
			block = shown;
			existing = true;
		} else if (shown) {
			// The note the runner made of the file a moment ago: the same block, now a spec.
			const { h: _h, ...rest } = shown;
			block = Block.parse({ ...rest, type: "spec", w: DEFAULT_WIDTH.spec, title, file: req.source });
			doc.transact(() => blocksMap(doc).set(block!.id, block!), "file");
		} else {
			const w = DEFAULT_WIDTH.spec;
			const spot = place(entry, w, Math.min(NOTE_MAX_HEIGHT, noteHeightFor(text, w)));
			block = addBlock(doc, { type: "spec", x: spot.x, y: spot.y, w, title, ...(own ? { file: req.source } : {}), by: "Agent" }, "file");
			const rel = noteFilePath(block);
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), text, "file");
			if (own) {
				entry.files.set(rel, hash(text));
				entry.texts.set(rel, text);
			}
		}
		let connected = 0;
		for (const { block: about } of targets) if (about && about.id !== block.id && connectBlocks(doc, block.id, about.id, { by: "Agent" }, "file")) connected++;
		return { ok: true, blockId: block.id, existing, connected, ...placed(block, measured) };
	}

	/**
	 * `yard-canvas monitor <id>`: a block for one of the workspace's monitors (flow, cron monitor, insight board or
	 * environment), or the one already showing it. The id is not checked against the API (the runner cannot); a
	 * block whose monitor does not exist shows as missing in the app.
	 */
	private monitor(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "monitor" }>): CanvasResult {
		const { doc } = entry;
		const type = monitorBlockTypeOf(req.id);
		if (!type) return { ok: false, error: `${req.id} is not a monitor id` };
		const measured = measure(entry);
		const existing = readBlocks(doc).find((b) => b.type === type && isMonitorBlock(b) && monitorIdOf(b) === req.id);
		if (existing) return { ok: true, blockId: existing.id, existing: true, ...placed(existing, measured) };
		const w = DEFAULT_WIDTH[type];
		const spot = place(entry, w, heightOf({ type, x: 0, y: 0, w } as Block));
		const ref = type === "environment" ? { environmentId: req.id } : { monitorId: req.id };
		const block = addBlock(doc, { type, x: spot.x, y: spot.y, w, title: req.title ?? "", ...ref, by: "Agent" } as Parameters<typeof addBlock>[1], "file");
		return { ok: true, blockId: block.id, existing: false, ...placed(block, measured) };
	}

	/**
	 * `yard-canvas goal <id>`: a block for one of the workspace's goals, or the one already showing it. As for a monitor,
	 * the id is not checked against the API; a block whose goal does not exist says so in the app.
	 */
	private goal(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "goal" }>): CanvasResult {
		const { doc } = entry;
		const measured = measure(entry);
		const existing = readBlocks(doc).find((b) => b.type === "goal" && b.goalId === req.id);
		if (existing) return { ok: true, blockId: existing.id, existing: true, ...placed(existing, measured) };
		const w = DEFAULT_WIDTH.goal;
		const spot = place(entry, w, heightOf({ type: "goal", x: 0, y: 0, w } as Block));
		const block = addBlock(doc, { type: "goal", x: spot.x, y: spot.y, w, title: req.title ?? "", goalId: req.id, by: "Agent" }, "file");
		return { ok: true, blockId: block.id, existing: false, ...placed(block, measured) };
	}

	/** `yard-canvas move`: the block goes to `x`,`y`, or to the free place nearest it when that would cover another block. */
	private move(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "move" }>): CanvasResult {
		const { doc } = entry;
		const block = this.target(readBlocks(doc), req.target);
		if (!block || block.type === "container") return { ok: false, error: `nothing on this canvas is ${req.target}` };
		const measured = measure(entry);
		const self = new Set([block.id]);
		const box = { ...boxOf(block, measured), x: req.x, y: req.y };
		// Out of its group, onto the canvas: a block moved by place is one the agent wants seen there.
		if (block.parent) moveOutOfContext(doc, block.id, req.x, req.y, "file");
		const blocks = readBlocks(doc);
		const relocated = overlapsAny(box, blocks, MIN_GAP, measured, self);
		const spot = relocated ? nearestFreeSpot(blocks, box.w, box.h, box, { measure: measured, without: self }) : { x: req.x, y: req.y };
		moveBlocks(doc, [{ id: block.id, ...spot }], "file");
		return { ok: true, blockId: block.id, ...placed(getBlock(doc, block.id)!, measured, relocated) };
	}

	/** The block a request names: by id, by its note's file, or by the file it shows. */
	private target(blocks: Block[], target: string): Block | undefined {
		return blocks.find((b) => b.id === target) ?? blocks.find((b) => (hasNoteText(b) ? noteFilePath(b) === target : (b.type === "image" || b.type === "file") && b.file === target));
	}

	/** `yard-canvas size`: a width, and a height or none (as tall as the content). */
	private size(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "size" }>): CanvasResult {
		const block = this.target(readBlocks(entry.doc), req.target);
		if (!block || block.type === "container" || block.type === "setup") return { ok: false, error: `nothing on this canvas is ${req.target}` };
		const clamped = clampSize(block.type, req.w, req.h ?? 0);
		const { h: _h, ...rest } = block;
		const sized = (req.h === undefined ? { ...rest, w: clamped.w } : { ...rest, w: clamped.w, h: clamped.h }) as Block;
		const measured = measure(entry);
		const box = boxOf(sized, measured);
		// At its new size it must not cover another block: it moves to the nearest free place, and nothing else does.
		const self = new Set([block.id]);
		const relocated = !sized.parent && overlapsAny(box, readBlocks(entry.doc), MIN_GAP, measured, self);
		const spot = relocated ? nearestFreeSpot(readBlocks(entry.doc), box.w, box.h, block, { measure: measured, without: self }) : block;
		const next = { ...sized, x: spot.x, y: spot.y } as Block;
		entry.doc.transact(() => blocksMap(entry.doc).set(block.id, next), "file");
		return { ok: true, blockId: block.id, ...placed(next, measured, relocated) };
	}

	/**
	 * In the workspace the excerpt hangs off the repository's block (`repos/<repo>`). A project's canvas has no repo
	 * blocks: there it names its repository, a checkout in the project directory (`<repo>/`, with its `.git`).
	 */
	private extract(entry: CanvasDoc, req: Extract<CanvasRequest, { op: "extract" }>): CanvasResult {
		const { doc, dir } = entry;
		const project = !!entry.ref.container;
		const { repo: slug, path } = req;
		const from = req.from;
		const to = from === undefined ? undefined : (req.to ?? from);
		const blocks = readBlocks(doc);
		const measured = measure(entry);
		if (project) {
			if (!isRepoSlug(slug) || !safeList(dir, slug).includes(".git")) return { ok: false, error: `no repository ${slug} in this project` };
			if (safeRead(dir, `${slug}/${path}`, 1) === null) return { ok: false, error: `${path} is not a file in ${slug}` };
			const same = blocks.find((b) => b.type === "code" && !b.repoBlockId && b.repo === slug && b.path === path && b.from === from && b.to === to);
			if (same) return { ok: true, blockId: same.id, existing: true, ...placed(same, measured) };
			const spot = place(entry, DEFAULT_WIDTH.code, codeHeightFor(from, to));
			const block = addBlock(doc, { type: "code", x: spot.x, y: spot.y, repoBlockId: "", repoId: "", repo: slug, path, from, to, by: "Agent" }, "file");
			return { ok: true, blockId: block.id, existing: false, ...placed(block, measured) };
		}
		const repo = blocks.find((b) => b.type === "repo" && b.slug === slug);
		if (entry.ref.sheet && repo?.type !== "repo") {
			// A sheet other than the first usually has no repo blocks: the excerpt names its repository under `repos/` itself.
			if (!isRepoSlug(slug) || safeRead(entry.workspaceDir, `repos/${slug}/${path}`, 1) === null) return { ok: false, error: `${path} is not a file in ${slug}` };
			const same = blocks.find((b) => b.type === "code" && !b.repoBlockId && b.repo === slug && b.path === path && b.from === from && b.to === to);
			if (same) return { ok: true, blockId: same.id, existing: true, ...placed(same, measured) };
			const spot = place(entry, DEFAULT_WIDTH.code, codeHeightFor(from, to));
			const block = addBlock(doc, { type: "code", x: spot.x, y: spot.y, repoBlockId: "", repoId: "", repo: slug, path, from, to, by: "Agent" }, "file");
			return { ok: true, blockId: block.id, existing: false, ...placed(block, measured) };
		}
		if (repo?.type !== "repo") return { ok: false, error: `no repository block for ${slug} on the canvas` };
		if (safeRead(entry.workspaceDir, `repos/${slug}/${path}`, 1) === null) return { ok: false, error: `${path} is not a file in ${slug}` };
		const existing = blocks.find((b) => b.type === "code" && b.repoBlockId === repo.id && b.path === path && b.from === from && b.to === to);
		if (existing) return { ok: true, blockId: existing.id, existing: true, ...placed(existing, measured) };
		const layout = readSettings(doc).layout;
		const spot = layout === "free" ? spotBeside(blocks, repo, DEFAULT_WIDTH.code, codeHeightFor(from, to), measured) : place(entry, DEFAULT_WIDTH.code, codeHeightFor(from, to), { x: repo.x + repo.w + 40, y: repo.y });
		const block = addBlock(doc, { type: "code", x: spot.x, y: spot.y, repoBlockId: repo.id, repoId: repo.repoId, path, from, to, by: "Agent" }, "file");
		return { ok: true, blockId: block.id, existing: false, ...placed(block, measured) };
	}
}
