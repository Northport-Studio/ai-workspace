import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { html, text, warnings } from "../testing/ssr.ts";
import { AGENT_MARKS, agentMarkFor, agentName, byAccount, fallbackColour, type MarkSource } from "./agent-mark.ts";

const ui = join(import.meta.dir, "..");
const here = import.meta.dir;

describe("agent marks", () => {
	test("an unknown agent takes its colour from the catalog's data", () => {
		const catalog: MarkSource[] = [{ provider: "zed", name: "Zed Agent", mark: { bg: "var(--label-4)" } }];
		const mark = agentMarkFor("zed", catalog);
		expect(mark.bg).toBe("var(--label-4)");
		expect(mark.label).toBe("Ze");
		expect(mark.fg).toBe("var(--text-inv)");
		expect(mark.title).toBe("Zed Agent");
		expect(agentMarkFor("claude").fg).toBe("var(--on-accent)");
	});

	test("an agent with no colour anywhere gets a label hue from its id, the same each time", () => {
		const catalog: MarkSource[] = [{ provider: "nova", name: "Nova" }];
		const bg = agentMarkFor("nova", catalog).bg;
		expect(bg).toMatch(/^var\(--label-[1-8]\)$/);
		expect(bg).toBe(fallbackColour("nova"));
		expect(agentMarkFor("not-listed", []).label).toBe("No");
	});

	test("the built-in agents come from the table, and the catalog names them", () => {
		expect(agentMarkFor("claude")).toMatchObject({ label: AGENT_MARKS.claude!.label, bg: "var(--provider-claude)", title: "Claude Code" });
		expect(agentName("claude")).toBe("Claude");
		expect(agentName("codex")).toBe("Codex");
	});

	test("choices group by account in order", () => {
		const groups = byAccount([
			{ agent: "claude", account: "Work", owner: "Ann" },
			{ agent: "codex", account: "Personal" },
			{ agent: "codex", account: "Work", owner: "Ann" },
		]);
		expect(groups.map((g) => [g.account, g.owner, g.choices.map((c) => c.agent)])).toEqual([
			["Work", "Ann", ["claude", "codex"]],
			["Personal", undefined, ["codex"]],
		]);
	});
});

describe("objects render on Pane's classes", () => {
	test("AgentMark is a .p-avatar.agent with its colours as variables", async () => {
		const AgentMark = (await import("./AgentMark.svelte")).default;
		const out = html(AgentMark, { label: "Ze", bg: "var(--label-4)", fg: "var(--on-accent)", size: "sm" });
		expect(out).toContain('class="p-avatar agent sm"');
		expect(out).toContain("--ag-bg: var(--label-4)");
		expect(out).toContain(">Ze<");
	});

	test("ObjectChip shows each state", async () => {
		const ObjectChip = (await import("./ObjectChip.svelte")).default;
		const ok = html(ObjectChip, { type: "issue", id: "YRD-12", title: "Fix it", project: { key: "YRD", hue: 3 } });
		expect(ok).toContain("p-chip xproj");
		expect(ok).toContain('data-type="issue"');
		expect(ok).not.toContain("data-state");
		expect(ok).toContain("p-pdot p-hue3");
		expect(ok).toContain("#i-circle-dot");
		expect(html(ObjectChip, { type: "doc", title: "Gone", state: "missing" })).toContain('data-state="missing"');
		expect(html(ObjectChip, { type: "doc", title: "Gone", state: "missing" })).toContain("#i-circle-slash");
		const locked = html(ObjectChip, { type: "doc", title: "Secret", state: "no-access" });
		expect(locked).toContain("No access");
		expect(locked).not.toContain("Secret");
		expect(locked).toContain("#i-lock");
		expect(html(ObjectChip, { type: "doc", title: "Old", state: "archived" })).toContain("#i-archive");
		const loading = html(ObjectChip, { type: "doc", state: "loading" });
		expect(loading).toContain('data-state="loading"');
		expect(loading).toContain('aria-busy="true"');
		expect(html(ObjectChip, { type: "doc", title: "A", selected: true, show: "hover" })).toContain("is-selected is-hover");
		expect(html(ObjectChip, { type: "doc", title: "A", onremove: () => {} })).toContain('aria-label="Unlink A"');
	});

	test("ProjectTag, BundleName", async () => {
		const ProjectTag = (await import("./ProjectTag.svelte")).default;
		const BundleName = (await import("./BundleName.svelte")).default;
		expect(html(ProjectTag, { key: "YRD", hue: 2, name: "Yard" })).toContain('class="p-proj"');
		const b = html(BundleName, { type: "proto", name: "Checkout" });
		expect(b).toContain('class="p-bundle"');
		expect(b).toContain(".yproto");
	});

	test("RunCard: status, steps, a mark from the catalog", async () => {
		const RunCard = (await import("./RunCard.svelte")).default;
		const out = html(RunCard, {
			agent: "codex",
			title: "Fix the build",
			status: "running",
			sub: "2m",
			steps: [
				{ label: "Read", status: "done" },
				{ label: "Edit", status: "running", time: "now" },
			],
			footer: text("foot"),
		});
		expect(out).toContain("p-run is-running");
		expect(out).toContain("--ag-bg: var(--provider-openai)");
		expect(out).toContain("p-step running");
		expect(out).toContain("p-i sm spin");
		expect(out).toContain("p-run-foot");
		expect(out).not.toContain("Run options");
	});

	test("ModelPicker, StartWork and AskButton render their triggers closed", async () => {
		const ModelPicker = (await import("./ModelPicker.svelte")).default;
		const StartWork = (await import("./StartWork.svelte")).default;
		const AskButton = (await import("./AskButton.svelte")).default;
		const accounts = [{ agent: "claude", account: "Work" }];
		const m = html(ModelPicker, { value: accounts[0], accounts, showAccount: true });
		expect(m).toContain('class="p-model"');
		expect(m).toContain('aria-haspopup="menu"');
		expect(m).toContain('aria-expanded="false"');
		expect(m).toContain("Claude");
		const s = html(StartWork, { agent: "claude", account: "Work", accounts, primary: true });
		expect(s).toContain("p-split sm p-startwork");
		expect(s).toContain("Start with Claude");
		expect(s).toContain('aria-label="Choose agent and account"');
		const a = html(AskButton, { pressed: true });
		expect(a).toContain("p-btn ghost p-ask");
		expect(a).toContain('aria-pressed="true"');
		expect(a).toContain("Ask Claude");
		expect(a).toContain('class="p-kbd"');
	});

	test("Avatar and AvatarStack are .p-avatar and .p-avatars; avatarColor still gives a class", async () => {
		const mod = await import("../Avatar.svelte");
		const AvatarStack = (await import("../AvatarStack.svelte")).default;
		expect(mod.avatarColor("x")).toMatch(/^bg-avatar-[1-6]$/);
		expect(mod.avatarVar("x")).toBe(`var(--avatar-${mod.avatarColor("x").slice(-1)})`);
		expect(mod.initials("Alex Kim")).toBe("AL");
		const one = html(mod.default, { name: "Alex Kim", size: 32, square: true });
		expect(one).toContain("p-avatar");
		expect(one).toContain("AL");
		expect(one).toContain(`--c: ${mod.avatarVar("Alex Kim")}`);
		const stack = html(AvatarStack, { people: ["a", "b", "c"].map((id) => ({ id, name: id })), max: 2 });
		expect(stack).toContain("p-avatars");
		expect(stack).toContain("+1");
	});

	test("no compiler warnings", () => {
		for (const f of ["AgentMark", "ObjectChip", "ProjectTag", "BundleName", "RunCard", "ModelPicker", "StartWork", "AskButton"]) {
			expect(warnings(join(here, `${f}.svelte`))).toEqual([]);
		}
		for (const f of ["Avatar", "AvatarStack", "Logo"]) expect(warnings(join(ui, `${f}.svelte`))).toEqual([]);
	});
});
