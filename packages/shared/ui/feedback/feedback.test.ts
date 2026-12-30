import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { html, text, warnings } from "../testing/ssr.ts";

const ui = join(import.meta.dir, "..");
const PORTED = [
	"Button.svelte",
	"IconButton.svelte",
	"Spinner.svelte",
	"Dot.svelte",
	"Status.svelte",
	"Tag.svelte",
	"SplitButton.svelte",
	"Toolbar.svelte",
	"ToolbarButton.svelte",
	"feedback/Badge.svelte",
	"feedback/Count.svelte",
	"feedback/Alert.svelte",
	"feedback/Progress.svelte",
	"feedback/Toast.svelte",
	"feedback/ToastHost.svelte",
	"feedback/ConfirmDelete.svelte",
	"controls/Kbd.svelte",
	"controls/Tooltip.svelte",
	"controls/Banner.svelte",
	"controls/EmptyState.svelte",
	"controls/Skeleton.svelte",
	"controls/Toaster.svelte",
];

describe("F16 actions and feedback", () => {
	test("every ported file compiles without warnings", () => {
		for (const f of PORTED) expect([f, warnings(join(ui, f))]).toEqual([f, []]);
	});

	test("Button: variants and sizes map to .p-btn classes, loading locks it", async () => {
		const { default: Button, buttonClass } = await import("../Button.svelte");
		expect(buttonClass("secondary", "md")).toEqual(["p-btn"]);
		expect(buttonClass("primary", "lg")).toEqual(["p-btn", "primary", "lg"]);
		expect(buttonClass("link", "xs")).toEqual(["p-btn", "p-btn-link", "sm"]);
		const out = html(Button, { variant: "danger", loading: true, children: text("Delete") });
		expect(out).toMatch(/class="p-btn danger is-loading(?: svelte-\w+)?"/);
		expect(out).toContain("disabled");
		expect(out).toContain('aria-busy="true"');
		const link = html(Button, { href: "/x", disabled: true, children: text("Go") });
		expect(link).toContain("<a");
		expect(link).toContain('aria-disabled="true"');
		expect(link).toContain("is-disabled");
		expect(html(Button, { pressed: true, children: text("Docs") })).toContain('aria-pressed="true"');
		expect(html(Button, { show: "focus", children: text("A") })).toContain("is-focus");
	});

	test("IconButton is named by its label", async () => {
		const { default: IconButton } = await import("../IconButton.svelte");
		const out = html(IconButton, { label: "Close", variant: "bare", children: text("x") });
		expect(out).toContain('aria-label="Close"');
		expect(out).toContain("p-ib");
	});

	test("Spinner is a status with a name", async () => {
		const { default: Spinner } = await import("../Spinner.svelte");
		const out = html(Spinner, {});
		expect(out).toContain('role="status"');
		expect(out).toContain("p-spinner");
		expect(out).toContain("Working");
	});

	test("StatusDot (Dot) and Status draw Pane's tones", async () => {
		const { default: Dot } = await import("../Dot.svelte");
		expect(html(Dot, { tone: "ok", label: "Online" })).toContain("p-status");
		const { default: Status } = await import("../Status.svelte");
		const chip = html(Status, { tone: "danger", label: "Failed" });
		expect(chip).toContain("p-badge danger");
		const banner = html(Status, { tone: "warn", label: "Stale", variant: "banner" });
		expect(banner).toContain("p-alert");
	});

	test("Badge, Tag and Count", async () => {
		const { default: Badge } = await import("./Badge.svelte");
		expect(html(Badge, { tone: "success", solid: true, children: text("Live") })).toContain('class="p-badge success solid"');
		expect(html(Badge, { children: text("Draft") })).toContain('class="p-badge"');
		const { default: Tag } = await import("../Tag.svelte");
		expect(html(Tag, { children: text("docs") })).toContain("p-badge outline");
		const { default: Count } = await import("./Count.svelte");
		expect(html(Count, { value: 3 })).toContain('class="p-count">3<');
		expect(html(Count, { value: 3, tone: "muted" })).toContain("p-count muted");
	});

	test("Alert: danger is announced at once, others are a status", async () => {
		const { default: Alert } = await import("./Alert.svelte");
		expect(html(Alert, { tone: "danger", title: "Failed" })).toContain('role="alert"');
		const out = html(Alert, { tone: "info", title: "Heads up", children: text("Body") });
		expect(out).toContain('role="status"');
		expect(out).toContain("p-alert-title");
		expect(out).toContain("p-alert-text");
	});

	test("Progress clamps and goes indeterminate without a value", async () => {
		const { default: Progress } = await import("./Progress.svelte");
		const out = html(Progress, { value: 140, label: "Upload" });
		expect(out).toContain('role="progressbar"');
		expect(out).toContain('aria-valuenow="100"');
		expect(out).toContain("--v: 100%");
		const run = html(Progress, {});
		expect(run).toContain("indeterminate");
		expect(run).not.toContain("aria-valuenow");
	});

	test("Toast and ToastHost", async () => {
		const { default: Toast } = await import("./Toast.svelte");
		const out = html(Toast, { tone: "success", title: "Saved", action: { label: "Undo", keys: "⌘Z", onpress: () => {} }, ondismiss: () => {} });
		expect(out).toContain("p-toast success");
		expect(out).toContain("p-toast-action");
		expect(out).toContain('aria-label="Dismiss"');
		expect(html(Toast, { tone: "danger", title: "Failed" })).toContain('role="alert"');
		const { default: ToastHost } = await import("./ToastHost.svelte");
		const host = html(ToastHost, { placement: "static", toasts: [{ id: "a", title: "One" }, { id: "b", title: "Two" }], ondismiss: () => {} });
		expect(host).toContain("p-toasts static");
		expect(host).toContain('aria-live="polite"');
		expect(host.match(/p-toast-text/g)?.length).toBe(2);
	});

	test("ConfirmDelete draws nothing while closed", async () => {
		const { default: ConfirmDelete } = await import("./ConfirmDelete.svelte");
		expect(html(ConfirmDelete, { open: false, name: "x", onconfirm: () => {}, oncancel: () => {} }).trim()).toBe("");
	});

	test("Toolbar is a named toolbar; ToolbarButton is a toggle with a name", async () => {
		const { default: Toolbar } = await import("../Toolbar.svelte");
		const bar = html(Toolbar, { label: "Formatting", size: "sm", children: text("b") });
		expect(bar).toContain('role="toolbar"');
		expect(bar).toContain('aria-label="Formatting"');
		expect(bar).toContain("p-toolbar sm");
		const { default: ToolbarButton } = await import("../ToolbarButton.svelte");
		const ib = html(ToolbarButton, { icon: "bold", label: "Bold", iconOnly: true, pressed: true });
		expect(ib).toContain("p-ib");
		expect(ib).toContain('aria-label="Bold"');
		expect(ib).toContain('aria-pressed="true"');
		expect(html(ToolbarButton, { label: "Comments" })).toContain("p-tbtn");
	});

	test("SplitButton: a main button and a menu caret", async () => {
		const { default: SplitButton } = await import("../SplitButton.svelte");
		const out = html(SplitButton, { label: "Run", variant: "primary", items: [{ id: "a", label: "A" }], onclick: () => {}, onselect: () => {} });
		expect(out).toContain("p-split");
		expect(out).toContain('aria-haspopup="menu"');
		expect(out).toContain('aria-expanded="false"');
		expect(out).toContain("caret");
	});

	test("Kbd, Banner, EmptyState, Skeleton keep their props", async () => {
		const { default: Kbd } = await import("../controls/Kbd.svelte");
		expect(html(Kbd, { children: text("Esc") })).toContain('<kbd class="p-kbd">');
		expect(html(Kbd, { keys: ["⌘", "K"] }).match(/p-kbd/g)?.length).toBe(2);
		const { default: Banner } = await import("../controls/Banner.svelte");
		const red = html(Banner, { tone: "red", children: text("Down"), "data-x": "1" });
		expect(red).toContain('role="alert"');
		expect(red).toContain("p-banner danger");
		expect(red).toContain('data-x="1"');
		const { default: EmptyState } = await import("../controls/EmptyState.svelte");
		expect(html(EmptyState, { size: "page", title: "Nothing", icon: "inbox", children: text("Yet") })).toContain("p-empty-title");
		const { default: Skeleton } = await import("../controls/Skeleton.svelte");
		const sk = html(Skeleton, { width: 240 });
		expect(sk).toContain("p-skel text");
		expect(sk).toContain("width: 240px");
	});
});
