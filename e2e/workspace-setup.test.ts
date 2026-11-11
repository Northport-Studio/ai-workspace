import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * A workspace stuck in setup, or whose setup failed: the screen says what it waits on or why it failed, and its owner
 * can retry, reset its files or open its settings. Nobody else gets those actions.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let workspaceId: string;

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };
const setState = (status: "provisioning" | "error" | "ready", ago = 0, error = "") =>
	e2e.api("alex", `/v1/test/workspaces/setup-state?workspace=${workspaceId}&status=${status}&ago=${ago}&error=${encodeURIComponent(error)}`, { method: "POST" });

describe("workspace setup screen", () => {
	test(
		"setting up for a moment: a spinner and no actions",
		journey("just started", () => [alex], async () => {
			await setState("provisioning", 5);
			alex = await e2e.open("alex", "/:org/w/:workspace");
			await alex.locator("[data-workspace-state='provisioning']").waitFor(T);
			expect(await alex.locator("[data-workspace-setup-actions]").count()).toBe(0);
		}),
		60_000,
	);

	test(
		"stuck for more than two minutes: the owner gets Retry setup, Reset workspace files and Workspace settings",
		journey("stuck", () => [alex, hannah], async () => {
			await setState("provisioning", 300);
			await alex.reload({ waitUntil: "domcontentloaded" });
			const state = alex.locator("[data-workspace-state='provisioning'][data-workspace-slow]");
			await state.waitFor(T);
			expect(await alex.locator("[data-workspace-setup-detail]").innerText()).toContain("longer than usual");
			const actions = alex.locator("[data-workspace-setup-actions] button");
			expect(await actions.allInnerTexts()).toEqual(["Retry setup", "Reset workspace files", "Workspace settings"]);
			await keepShot(alex, "workspace-setup-stuck");

			// The reset asks first and says what is kept.
			await alex.getByRole("button", { name: "Reset workspace files" }).click();
			const dialog = alex.getByRole("dialog");
			await dialog.waitFor(T);
			expect(await dialog.innerText()).toContain("repositories, projects, canvas and settings are kept");
			await keepShot(alex, "workspace-setup-reset-confirm");
			await dialog.getByRole("button", { name: "Cancel" }).click();

			// Settings open from the setup screen, though the sidebar is hidden.
			await alex.getByRole("button", { name: "Workspace settings" }).click();
			await alex.locator("[role='dialog']").filter({ hasText: "General" }).first().waitFor(T);
			expect(new URL(alex.url()).search).toContain("settings");

			// Someone who is not an owner sees why it waits, without the actions.
			hannah = await e2e.open("hannah", "/:org/w/:workspace");
			await hannah.locator("[data-workspace-state='provisioning']").waitFor(T);
			expect(await hannah.locator("[data-workspace-setup-actions]").count()).toBe(0);
		}),
		90_000,
	);

	test(
		"setup failed: the reason, and the same three actions for the owner",
		journey("failed", () => [alex], async () => {
			await setState("error", 0, "Setup did not finish on box-01 within 10 minutes.");
			await alex.goto(e2e.baseUrl + e2e.path("/:org/w/:workspace"), { waitUntil: "domcontentloaded" });
			await alex.locator("[data-workspace-state='error']").waitFor(T);
			expect(await alex.locator("[data-workspace-setup-detail]").innerText()).toBe("Setup did not finish on box-01 within 10 minutes.");
			expect(await alex.locator("[data-workspace-setup-actions] button").allInnerTexts()).toEqual(["Retry setup", "Reset workspace files", "Workspace settings"]);
			await keepShot(alex, "workspace-setup-failed");
			await setState("ready");
		}),
		60_000,
	);

	test(
		"a repository that is still cloning, or failed to clone: the frame, the repository menu and Settings say so",
		journey("clone-state", () => [alex], async () => {
			const repoState = (status: "cloning" | "ready" | "error", extra = "") => e2e.api("alex", `/v1/test/workspaces/repo-state?workspace=${workspaceId}&repo=atlas&status=${status}${extra}`, { method: "POST" });
			await repoState("cloning", "&percent=45");
			await alex.goto(e2e.baseUrl + e2e.path("/:org/w/:workspace"), { waitUntil: "domcontentloaded" });
			const strip = alex.locator("[data-cloning-strip]");
			await strip.waitFor(T);
			expect(await strip.innerText()).toContain("Cloning 45%");
			await keepShot(alex, "workspace-cloning-strip");

			// The new project's repository menu: the cloning one is there, says how far it is, and cannot be picked.
			// The board's request bar shows with a block selected.
			await alex.locator("[data-note-head]").first().click();
			const request = alex.locator("[data-board-request]");
			await request.waitFor(T);
			await request.locator("[data-composer-repo]").click();
			const state = alex.locator("[data-work-repo-state]").first();
			await state.waitFor(T);
			expect(await state.innerText()).toBe("Cloning 45%");
			// Its rows are checked when the repository is in the context already (menuitemradio).
			expect(await alex.getByRole("menuitemradio").filter({ has: state }).isDisabled()).toBe(true);
			await keepShot(alex, "workspace-repo-menu-cloning");
			await alex.keyboard.press("Escape");

			// Failed: no strip; Settings → Repositories gives the reason.
			await repoState("error", `&error=${encodeURIComponent("northport/atlas uses Git LFS, and git-lfs is not installed on the runner's machine.")}`);
			await strip.waitFor({ state: "detached", ...T });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?settings=repositories`, { waitUntil: "domcontentloaded" });
			const row = alex.locator("[data-repository='northport/atlas']");
			await row.waitFor(T);
			expect(await row.innerText()).toContain("Could not be cloned");
			expect(await row.locator("[data-repository-reason]").innerText()).toContain("git-lfs");
			await keepShot(alex, "workspace-repo-settings-failed");
			await repoState("ready");
		}),
		90_000,
	);

	test(
		"a project whose setup failed says why in its bar, its terminal and its chat, never that it is still being set up",
		journey("project-setup-failed", () => [alex], async () => {
			const project = e2e.seeded.container!;
			const reason = "Cloning northport/atlas: northport/atlas uses Git LFS, and git-lfs is not installed on the runner's machine.";
			await e2e.api("alex", `/v1/test/containers/setup-state?container=${project.id}&error=${encodeURIComponent(reason)}`, { method: "POST" });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${project.slug}`, { waitUntil: "domcontentloaded" });
			const bar = alex.locator("[data-next-step][data-setup-failed]");
			await bar.waitFor(T);
			expect(await bar.innerText()).toContain("Setup failed");
			expect(await bar.innerText()).toContain("git-lfs is not installed");
			expect(await bar.innerText()).not.toContain("writing the spec");
			expect(await bar.getByRole("button", { name: "Retry setup" }).count()).toBe(1);

			const chatBanner = alex.locator("[data-chat-setup-failed]");
			await chatBanner.waitFor(T);
			expect(await chatBanner.innerText()).toContain(reason);
			expect(await chatBanner.getByRole("button", { name: "Retry setup" }).count()).toBe(1);

			if (!(await alex.locator("[data-panel='terminal']").count())) await alex.locator("[data-footer-terminal]").click();
			const terminal = alex.locator("[data-terminal-setup-failed]");
			await terminal.waitFor(T);
			expect(await terminal.innerText()).toContain(`Setup failed: ${reason}`);
			expect(await alex.locator("[data-panel='terminal']").innerText()).not.toContain("still being set up");
			await keepShot(alex, "project-setup-failed");

			// Retry sets it up again: the failure leaves the bar, the chat and the terminal.
			// What git said, under Details: the command, how it ended and its output, with Copy.
			const detail = {
				step: "worktree",
				repo: "atlas",
				args: ["git", "-c", "credential.helper=", "-c", "filter.lfs.process=", "worktree", "add", "-q", "--no-track", "-b", project.slug, `C:\\Users\\alex\\yard\\ws\\${project.slug}\\atlas`, "main"],
				cwd: "C:\\Users\\alex\\yard\\ws\\repos\\atlas",
				code: 128,
				timedOut: false,
				durationMs: 4200,
				output: "Downloading Art/hero.blend (12 MB)\nError downloading object: Art/hero.blend (ce9bcc5): Smudge error: batch response: Authentication required\nerror: external filter 'git-lfs filter-process' failed\nfatal: Art/hero.blend: smudge filter lfs failed",
				git: "C:\\Program Files\\Git\\bin\\git.exe",
				gitLfs: "git-lfs/3.8.1 (GitHub; windows amd64; go 1.27.3)",
				home: "C:\\Users\\alex\\yard\\ws",
				path: "C:\\Users\\alex\\.yard\\bin;C:\\Program Files\\Git\\bin;C:\\Program Files\\Git\\usr\\bin;C:\\Windows\\system32",
			};
			const lfsReason = "Creating the worktree for northport/atlas: GitHub refused the Git LFS download for this repository. Check that Yard's GitHub access covers it, then retry. (git said: fatal: Art/hero.blend: smudge filter lfs failed)";
			await e2e.api("alex", `/v1/test/containers/setup-state?container=${project.id}&error=${encodeURIComponent(lfsReason)}&detail=${encodeURIComponent(JSON.stringify(detail))}`, { method: "POST" });
			// The "…" says there is more; behind it, the Details are open.
			await bar.locator("[data-next-more][data-attention]").waitFor(T);
			await bar.getByRole("button", { name: "More next steps" }).click();
			const details = alex.locator("[data-setup-detail]");
			await details.waitFor(T);
			await alex.locator("[data-setup-detail-output]").waitFor(T);
			expect(await details.innerText()).toContain("worktree add");
			expect(await details.innerText()).toContain("exit 128 after 4.2 s");
			expect(await details.innerText()).toContain("git-lfs/3.8.1");
			await keepShot(alex, "project-setup-failed-details");
			await details.locator("[data-setup-detail-toggle]").click();
			expect(await alex.locator("[data-setup-detail-output]").count()).toBe(0);
			await alex.keyboard.press("Escape");

			await bar.getByRole("button", { name: "Retry setup" }).click();
			await alex.locator("[data-next-step][data-setup-failed]").waitFor({ state: "detached", timeout: 30_000 });
			await chatBanner.waitFor({ state: "detached", ...T });
			expect(await alex.locator("[data-terminal-setup-failed]").count()).toBe(0);
		}),
		90_000,
	);
});
