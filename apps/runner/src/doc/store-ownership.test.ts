import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { addBlock, noteFragmentName } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import { DocStore } from "./store.ts";

const WS = "ws_own0000000000000000000000";
const SHEET = "sht_own000000000000000000000";
const home = mkdtempSync(join(tmpdir(), "yard-own-"));
const sheetDir = join(home, "sheets", SHEET);
mkdirSync(sheetDir, { recursive: true });
const account = { workspaceId: WS, home, uid: 1000, gid: 1000 } as never;

/** Every path the store handed to the workspace user. */
const chowned = new Set<string>();
const store = new DocStore({
	dirFor: () => ({ account, dir: sheetDir }),
	chown: (path) => void chowned.add(path),
	commit: async () => null,
	restore: async () => "",
	head: async () => null,
	emitUpdate: () => {},
	emitDirty: () => {},
	emitHistory: () => {},
	touched: () => {},
	timings: { materializeMs: 10, autosaveMs: 60_000, rescanMs: 60_000 },
});
afterAll(() => {
	store.stop();
	rmSync(home, { recursive: true, force: true });
});

test("a sheet's canvas/ belongs to the workspace user, so the agent can add notes beside the runner's", async () => {
	const ref = { workspaceId: WS, container: null, sheet: SHEET };
	const entry = await store.open(ref);
	expect(chowned.has(join(sheetDir, "canvas"))).toBe(true);

	// A directory the runner makes for a file it writes is the user's too, not only the file.
	rmSync(join(sheetDir, "canvas"), { recursive: true });
	chowned.clear();
	const replica = new Y.Doc();
	Y.applyUpdate(replica, Y.encodeStateAsUpdate(entry.doc));
	const note = addBlock(replica, { type: "note", x: 0, y: 0 });
	applyMarkdownToFragment(replica.getXmlFragment(noteFragmentName(note.id)), "# Users growth\n", "user");
	await store.apply(ref, Buffer.from(Y.encodeStateAsUpdate(replica)).toString("base64"));
	store.materialize(entry);
	expect(chowned.has(join(sheetDir, "canvas", `${note.id}.md`))).toBe(true);
	expect(chowned.has(join(sheetDir, "canvas"))).toBe(true);
});
