import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { html, warnings } from "../testing/ssr.ts";
import { inlineEditKey, rovingNext, sliderFill, sliderKey } from "./keys.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

describe("rovingNext (Segmented, RadioGroup)", () => {
	test("arrows move one and wrap at both ends", () => {
		expect(rovingNext("ArrowRight", 0, 3)).toBe(1);
		expect(rovingNext("ArrowDown", 2, 3)).toBe(0);
		expect(rovingNext("ArrowLeft", 0, 3)).toBe(2);
		expect(rovingNext("ArrowUp", 1, 3)).toBe(0);
	});
	test("Home and End go to the first and last that can be chosen", () => {
		expect(rovingNext("Home", 2, 4, [true, false, false, false])).toBe(1);
		expect(rovingNext("End", 0, 4, [false, false, false, true])).toBe(2);
	});
	test("disabled choices are stepped over, wrapping too", () => {
		expect(rovingNext("ArrowRight", 0, 4, [false, true, true, false])).toBe(3);
		expect(rovingNext("ArrowRight", 3, 4, [true, false, false, false])).toBe(1);
		expect(rovingNext("ArrowLeft", 1, 3, [true, false, false])).toBe(2);
	});
	test("other keys and empty groups do not move", () => {
		expect(rovingNext("a", 0, 3)).toBe(-1);
		expect(rovingNext("Tab", 0, 3)).toBe(-1);
		expect(rovingNext("ArrowRight", 0, 0)).toBe(-1);
		expect(rovingNext("ArrowRight", 0, 2, [false, true])).toBe(0);
	});
});

describe("sliderKey", () => {
	const range = { min: 0, max: 100, step: 5 };
	test("arrows one step, Shift and Page keys ten, Home/End the ends", () => {
		expect(sliderKey("ArrowRight", false, 50, range)).toBe(55);
		expect(sliderKey("ArrowDown", false, 50, range)).toBe(45);
		expect(sliderKey("ArrowUp", true, 10, range)).toBe(60);
		expect(sliderKey("PageDown", false, 80, range)).toBe(30);
		expect(sliderKey("Home", false, 80, range)).toBe(0);
		expect(sliderKey("End", false, 80, range)).toBe(100);
	});
	test("clamps to the range and snaps to the step", () => {
		expect(sliderKey("ArrowRight", true, 95, range)).toBe(100);
		expect(sliderKey("ArrowLeft", false, 2, range)).toBe(0);
		expect(sliderKey("ArrowRight", false, 0.2, { min: 0, max: 1, step: 0.1 })).toBe(0.3);
	});
	test("leaves other keys alone", () => expect(sliderKey("Enter", false, 50, range)).toBeNull());
	test("sliderFill is the --v percentage", () => {
		expect(sliderFill(40, 0, 100)).toBe("40%");
		expect(sliderFill(150, 0, 100)).toBe("100%");
		expect(sliderFill(1, 0, 3)).toBe("33.3%");
	});
});

describe("inlineEditKey", () => {
	test("Enter or F2 starts an idle edit; Esc does nothing then", () => {
		expect(inlineEditKey("Enter", { editing: false })).toBe("start");
		expect(inlineEditKey("F2", { editing: false })).toBe("start");
		expect(inlineEditKey("Escape", { editing: false })).toBeNull();
	});
	test("Esc cancels, Enter commits", () => {
		expect(inlineEditKey("Escape", { editing: true })).toBe("cancel");
		expect(inlineEditKey("Enter", { editing: true })).toBe("commit");
		expect(inlineEditKey("a", { editing: true })).toBeNull();
	});
	test("multiline: Enter is a new line, Mod+Enter commits, Esc still cancels", () => {
		expect(inlineEditKey("Enter", { editing: true, multiline: true })).toBeNull();
		expect(inlineEditKey("Enter", { editing: true, multiline: true, mod: true })).toBe("commit");
		expect(inlineEditKey("Escape", { editing: true, multiline: true })).toBe("cancel");
	});
});

const files = ["../TextField.svelte", "../TextArea.svelte", "../Checkbox.svelte", "../Toggle.svelte", "../controls/Segmented.svelte", "../controls/Select.svelte", "../controls/RadioCard.svelte", "../controls/Field.svelte", "./SearchField.svelte", "./Radio.svelte", "./RadioGroup.svelte", "./Slider.svelte", "./InlineEdit.svelte"];

describe("compiles without warnings", () => {
	for (const f of files) test(f, () => expect(warnings(here(f))).toEqual([]));
});

describe("server markup on Pane classes", () => {
	test("TextField", async () => {
		const { default: TextField } = await import("../TextField.svelte");
		const out = html(TextField, { value: "a", label: "Name", error: "Required", size: "sm", prefix: "yard/" });
		expect(out).toContain('class="p-field');
		expect(out).toMatch(/class="p-input sm sunken is-error/);
		expect(out).toContain('class="p-affix');
		expect(out).toContain('class="p-field-error" role="alert"');
		expect(out).toContain('data-field="box"');
	});
	test("TextArea", async () => {
		const { default: TextArea } = await import("../TextArea.svelte");
		expect(html(TextArea, { value: "", label: "Notes" })).toContain("p-input area");
		expect(html(TextArea, { value: "", bare: true })).not.toContain("p-input");
	});
	test("Checkbox and Toggle/Switch keep their roles", async () => {
		const { default: Checkbox } = await import("../Checkbox.svelte");
		const { Switch } = await import("../inputs.ts");
		const on = html(Checkbox, { checked: true, label: "All" });
		expect(on).toContain('role="checkbox"');
		expect(on).toContain('aria-checked="true"');
		expect(on).toContain("p-box on");
		expect(html(Checkbox, { checked: false, mixed: true })).toContain('aria-checked="mixed"');
		const sw = html(Switch, { checked: true, label: "Wrap" });
		expect(sw).toContain('role="switch"');
		expect(sw).toContain("p-switch");
		expect(sw).toContain("p-track");
	});
	test("Segmented: one Tab stop on the chosen", async () => {
		const { default: Segmented } = await import("../controls/Segmented.svelte");
		const out = html(Segmented, { items: [{ value: "a", label: "A" }, { value: "b", label: "B" }], value: "b", onchange: () => {}, size: "sm" });
		expect(out).toContain('class="p-seg sm');
		expect(out).toContain('role="tablist"');
		expect(out).toMatch(/aria-selected="true" tabindex="0"[^>]*class="on/);
	});
	test("Select trigger", async () => {
		const { default: Select } = await import("../controls/Select.svelte");
		const out = html(Select, { value: "", options: [{ value: "a", label: "A" }], onchange: () => {}, label: "Role", error: "Pick one" });
		expect(out).toContain('role="combobox"');
		expect(out).toContain("p-select is-error");
		expect(out).toContain("p-select-value empty");
		expect(out).toContain("p-field-error");
	});
	test("RadioCard and Field", async () => {
		const { default: RadioCard } = await import("../controls/RadioCard.svelte");
		const card = html(RadioCard, { name: "n", value: "v", label: "Team", description: "Signed in", sample: "Aa", checked: true, onselect: () => {} });
		expect(card).toContain('class="p-optcard');
		expect(card).toContain("p-dot");
		expect(card).toContain("data-radio-sample");
		const { default: Field } = await import("../controls/Field.svelte");
		const { text } = await import("../testing/ssr.ts");
		expect(html(Field, { label: "Region", hint: "Where", children: text("x") })).toContain("p-field-hint");
	});
	test("SearchField with tokens", async () => {
		const { default: SearchField } = await import("./SearchField.svelte");
		const out = html(SearchField, { value: "", tokens: [{ key: "status", value: "open" }], onchange: () => {}, onremovetoken: () => {}, shortcut: "⌘K" });
		expect(out).toContain('role="search"');
		expect(out).toContain("p-search");
		expect(out).toContain('class="p-tk-op');
		expect(out).toContain('aria-label="Remove the status filter"');
		expect(out).toContain("p-kbd");
	});
	test("RadioGroup: one Tab stop, the chosen", async () => {
		const { default: RadioGroup } = await import("./RadioGroup.svelte");
		const out = html(RadioGroup, { options: [{ value: "a", label: "A" }, { value: "b", label: "B", sub: "Second" }, { value: "c", label: "C", disabled: true }], value: "b", label: "Pick", onchange: () => {}, direction: "row" });
		expect(out).toContain('role="radiogroup"');
		expect(out).toContain("p-radios row");
		expect(out.match(/tabindex="0"/g)?.length).toBe(1);
		expect(out).toMatch(/value="b" checked[^>]*tabindex="0"/);
		expect(out).toContain('class="p-sub"');
	});
	test("Slider", async () => {
		const { default: Slider } = await import("./Slider.svelte");
		const out = html(Slider, { value: 40, label: "Opacity", format: (v: number) => `${v}%`, ticks: [0, 50, 100], onchange: () => {} });
		expect(out).toContain("p-slider-head");
		expect(out).toContain("<output");
		expect(out).toContain("40%");
		expect(out).toContain("--v: 40%");
		expect(out).toContain("p-slider-ticks");
	});
	test("InlineEdit idle, empty and shown states", async () => {
		const { default: InlineEdit } = await import("./InlineEdit.svelte");
		const idle = html(InlineEdit, { value: "Roadmap", label: "Title", oncommit: () => {} });
		expect(idle).toContain('role="button"');
		expect(idle).toContain("p-inline-edit");
		expect(html(InlineEdit, { value: "", placeholder: "Untitled", oncommit: () => {} })).toContain("is-empty");
		expect(html(InlineEdit, { value: "x", show: "editing", oncommit: () => {} })).toContain("is-editing");
		expect(html(InlineEdit, { value: "x", show: "error", oncommit: () => {} })).toContain('role="alert"');
	});
});
