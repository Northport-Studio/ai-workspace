// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { DEFAULT_COMMANDS } from "#lib/commands/defaults.ts";
import { CommandRegistry } from "#lib/commands/registry.svelte.ts";
import type { CanvasState } from "./canvas.svelte.ts";
import { canvasKeys } from "./canvas-keys.ts";

/*
 * The canvas's keys as commands of the registry (late: after the page's own listeners): they pass on when focus is
 * elsewhere, a text field or a key a menu took keeps them, Escape is looked at by the canvas before the Inspect layer
 * takes it, a dialog stops them all, and the shell's capture-phase commands (⌘Z while Undo waits) come first.
 */

// The few DOM classes the key code reads, for a test without a DOM.
class FakeElement {
	isContentEditable = false;
	closest(_selector: string): FakeElement | null {
		return null;
	}
}
class FakeInput extends FakeElement {
	type = "text";
}
class FakeButton extends FakeElement {}
const saved: Record<string, unknown> = {};
const fakeDocument = { activeElement: null as FakeElement | null, body: new FakeElement(), modal: false, querySelector: (_: string) => (fakeDocument.modal ? {} : null) };
beforeAll(() => {
	for (const name of ["HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement", "HTMLButtonElement", "document"]) saved[name] = (globalThis as Record<string, unknown>)[name];
	Object.assign(globalThis, { HTMLElement: FakeElement, HTMLInputElement: FakeInput, HTMLTextAreaElement: class extends FakeElement {}, HTMLSelectElement: class extends FakeElement {}, HTMLButtonElement: FakeButton, document: fakeDocument });
});
afterAll(() => {
	for (const [name, value] of Object.entries(saved)) {
		if (value === undefined) delete (globalThis as Record<string, unknown>)[name];
		else (globalThis as Record<string, unknown>)[name] = value;
	}
});

type Press = KeyboardEvent & { defaultPrevented: boolean };
const press = (key: string, opts: { shift?: boolean; ctrl?: boolean; meta?: boolean; target?: FakeElement | null; taken?: boolean } = {}): Press => {
	const e = {
		key,
		code: key === " " ? "Space" : /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key,
		shiftKey: !!opts.shift,
		ctrlKey: !!opts.ctrl,
		metaKey: !!opts.meta,
		altKey: false,
		isComposing: false,
		timeStamp: 0,
		target: opts.target ?? null,
		defaultPrevented: !!opts.taken,
		preventDefault: () => void (e.defaultPrevented = true),
		stopPropagation: () => {},
	};
	return e as unknown as Press;
};

/** A canvas that records what the keys asked of it. */
function fakeCanvas() {
	const calls: string[] = [];
	const canvas = {
		calls,
		selection: new Set<string>(),
		singleSelection: null as { id: string; type: string } | null,
		readOnly: false,
		spaceHeld: false,
		expandedId: null,
		specs: { linkingFor: null, openId: null, close: () => calls.push("specs.close") },
		prototypes: { openId: null, close: () => calls.push("prototypes.close") },
		host: {},
		collapse: () => calls.push("collapse"),
		select: (ids: string[]) => calls.push(`select:${ids.join(",")}`),
		selectAll: () => calls.push("selectAll"),
		undo: () => calls.push("undo"),
		redo: () => calls.push("redo"),
		setMode: (mode: string) => calls.push(`mode:${mode}`),
		fit: () => calls.push("fit"),
		goToNearest: () => calls.push("nearest"),
		expand: (id: string) => calls.push(`expand:${id}`),
		activate: (id: string) => calls.push(`activate:${id}`),
		askDelete: () => calls.push("askDelete"),
		nudge: (dx: number, dy: number) => calls.push(`nudge:${dx},${dy}`),
		addNote: () => calls.push("addNote"),
	};
	return canvas;
}

/** A canvas root: focus is in it while `focused` is true. */
const fakeRoot = (inside: FakeElement) => ({ contains: (el: unknown) => el === inside }) as unknown as HTMLElement;

let registry: CommandRegistry;
let canvas: ReturnType<typeof fakeCanvas>;
let inCanvas: FakeElement;
let off: () => void;

beforeEach(() => {
	registry = new CommandRegistry({ mac: false, defaults: DEFAULT_COMMANDS });
	canvas = fakeCanvas();
	inCanvas = new FakeElement();
	fakeDocument.activeElement = inCanvas;
	fakeDocument.modal = false;
	off = canvasKeys(fakeRoot(inCanvas), canvas as unknown as CanvasState, () => canvas.calls.push("focus"), registry);
});

describe("canvas keys in the command registry", () => {
	test("a canvas key is the canvas's while it has the focus, and is late: the capture pass leaves it alone", () => {
		const e = press("a", { ctrl: true });
		expect(registry.handle(e)).toBe(false);
		expect(registry.handleLate(e)).toBe(true);
		expect(e.defaultPrevented).toBe(true);
		expect(canvas.calls).toEqual(["selectAll"]);
		expect(registry.active("canvas")).toBe(true);
		off();
		expect(registry.active("canvas")).toBe(false);
		expect(registry.handleLate(press("a", { ctrl: true }))).toBe(false);
	});

	test("with focus elsewhere the key passes on, untouched", () => {
		fakeDocument.activeElement = new FakeElement();
		const e = press("ArrowLeft");
		expect(registry.handleLate(e)).toBe(false);
		expect(e.defaultPrevented).toBe(false);
		expect(canvas.calls).toEqual([]);
	});

	test("focus nowhere in particular (the body) counts as the canvas's", () => {
		fakeDocument.activeElement = fakeDocument.body;
		expect(registry.handleLate(press("h"))).toBe(true);
		expect(canvas.calls).toEqual(["mode:hand"]);
	});

	test("fall-through: a newer canvas without the focus passes the key to the older one that has it", () => {
		const other = fakeCanvas();
		const offOther = canvasKeys(fakeRoot(new FakeElement()), other as unknown as CanvasState, () => {}, registry);
		expect(registry.handleLate(press("v"))).toBe(true);
		expect(other.calls).toEqual([]);
		expect(canvas.calls).toEqual(["mode:select"]);
		offOther();
	});

	test("Delete passes on with nothing selected", () => {
		const e = press("Delete");
		expect(registry.handleLate(e)).toBe(false);
		expect(e.defaultPrevented).toBe(false);
		canvas.selection.add("b1");
		expect(registry.handleLate(press("Backspace"))).toBe(true);
		expect(canvas.calls).toEqual(["askDelete"]);
	});

	test("nudges: 1px, 10px with Shift", () => {
		registry.handleLate(press("ArrowRight"));
		registry.handleLate(press("ArrowUp", { shift: true }));
		expect(canvas.calls).toEqual(["nudge:1,0", "nudge:0,-10"]);
	});

	test("a text field or contenteditable keeps its keys; Escape still reaches the canvas", () => {
		const field = new FakeInput();
		fakeDocument.activeElement = field;
		expect(registry.handleLate(press("n", { target: field }))).toBe(false);
		expect(registry.handleLate(press("ArrowLeft", { target: field }))).toBe(false);
		const editable = Object.assign(new FakeElement(), { isContentEditable: true });
		expect(registry.handleLate(press("Delete", { target: editable }))).toBe(false);
		expect(canvas.calls).toEqual([]);
		const esc = press("Escape", { target: field });
		expect(registry.handleLate(esc)).toBe(false);
		// The field has the focus, not the canvas: Escape clears nothing, but it was looked at.
		expect(esc.defaultPrevented).toBe(false);
	});

	test("a key a focused editor or menu took (defaultPrevented) is left alone, save Escape", () => {
		canvas.selection.add("b1");
		expect(registry.handleLate(press("ArrowDown", { taken: true }))).toBe(false);
		expect(registry.handleLate(press("Delete", { taken: true }))).toBe(false);
		expect(canvas.calls).toEqual([]);
		registry.handleLate(press("Escape", { taken: true }));
		expect(canvas.calls).toEqual(["select:"]);
	});

	test("Escape order: the open spec, prototype or block closes first; only then the selection clears", () => {
		const c = canvas as unknown as { specs: { openId: string | null }; expandedId: string | null };
		c.specs.openId = "s1";
		registry.handleLate(press("Escape"));
		c.specs.openId = null;
		c.expandedId = "b1";
		registry.handleLate(press("Escape"));
		c.expandedId = null;
		registry.handleLate(press("Escape"));
		expect(canvas.calls).toEqual(["specs.close", "focus", "collapse", "focus", "select:"]);
	});

	test("Escape: the canvas looks first, then the Inspect layer takes it while Inspect is on", () => {
		let inspecting = true;
		const left: string[] = [];
		registry.provide("inspect.leave", () => (inspecting ? void left.push("back") : false));
		const on = press("Escape");
		expect(registry.handleLate(on)).toBe(true);
		expect(on.defaultPrevented).toBe(true);
		expect(canvas.calls).toEqual(["select:"]);
		expect(left).toEqual(["back"]);
		inspecting = false;
		const offEsc = press("Escape");
		expect(registry.handleLate(offEsc)).toBe(false);
		expect(offEsc.defaultPrevented).toBe(false);
	});

	test("an open dialog stops every canvas key, Escape too", () => {
		fakeDocument.modal = true;
		expect(registry.handleLate(press("Escape"))).toBe(false);
		expect(registry.handleLate(press("a", { ctrl: true }))).toBe(false);
		expect(canvas.calls).toEqual([]);
	});

	test("while the app's Undo has something waiting, its capture-phase ⌘Z comes before the canvas's", () => {
		const undos: string[] = [];
		const offUndo = registry.provide("undo", () => void undos.push("app"));
		const e = press("z", { ctrl: true });
		expect(registry.handle(e)).toBe(true);
		// Stopped in the capture phase: the late pass never hears it.
		expect(undos).toEqual(["app"]);
		offUndo();
		expect(registry.handle(press("z", { ctrl: true }))).toBe(false);
		expect(registry.handleLate(press("z", { ctrl: true }))).toBe(true);
		expect(canvas.calls).toEqual(["undo"]);
	});

	test("Ctrl+Y redoes; ⌘Y on a Mac does not", () => {
		expect(registry.handleLate(press("y", { ctrl: true }))).toBe(true);
		const mac = new CommandRegistry({ mac: true, defaults: DEFAULT_COMMANDS });
		const macCanvas = fakeCanvas();
		canvasKeys(fakeRoot(inCanvas), macCanvas as unknown as CanvasState, () => {}, mac);
		expect(mac.handleLate(press("y", { meta: true }))).toBe(false);
		expect(canvas.calls).toEqual(["redo"]);
		expect(macCanvas.calls).toEqual([]);
	});

	test("Space on a focused button presses it; elsewhere it holds the pan", () => {
		const button = new FakeButton();
		const onButton = press(" ", { target: button });
		expect(registry.handleLate(onButton)).toBe(false);
		expect(onButton.defaultPrevented).toBe(false);
		expect(canvas.spaceHeld).toBe(false);
		expect(registry.handleLate(press(" "))).toBe(true);
		expect(canvas.spaceHeld).toBe(true);
	});

	test("Enter opens the one selected block: a link expands, a note activates; nothing selected passes on", () => {
		expect(registry.handleLate(press("Enter"))).toBe(false);
		canvas.singleSelection = { id: "l1", type: "link" };
		registry.handleLate(press("Enter"));
		canvas.singleSelection = { id: "n1", type: "note" };
		registry.handleLate(press("Enter"));
		expect(canvas.calls).toEqual(["expand:l1", "activate:n1"]);
	});

	test("the sheet lists the canvas's keys; the palette only what makes sense without a key, and runs it without the focus", () => {
		const sheet = registry.listing.find((g) => g.group === "Canvas")!.items.map((i) => i.id);
		expect(sheet).toContain("canvas.nudge");
		expect(sheet).toContain("canvas.pan");
		expect(sheet).not.toContain("canvas.redoCtrlY");
		const palette = registry.runnable.map((c) => c.id);
		expect(palette).toContain("canvas.fit");
		expect(palette).not.toContain("canvas.nudge");
		expect(palette).not.toContain("canvas.escape");
		fakeDocument.activeElement = new FakeElement();
		expect(registry.run("canvas.fit")).toBe(true);
		expect(canvas.calls).toEqual(["fit"]);
	});
});
