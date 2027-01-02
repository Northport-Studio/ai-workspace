/**
 * Instance settings that were environment variables: set on /admin/system, kept in `setting`, applied once at boot
 * where the variable is unset, and read-only while the variable sets them.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { setting } from "../db/schema/index.ts";
import { loadEnv } from "../env.ts";
import { body, claimAdmin, createTestApp, type TestApp } from "../testing/harness.ts";
import { INSTANCE_SETTING_PREFIX, envSourceOf, listInstanceSettings, updateInstanceSetting, withInstanceSettings } from "./instance-settings.ts";

let t: TestApp;
afterEach(() => t?.close());

type Row = { key: string; value: string; source: string; restart: boolean };

describe("instance settings", () => {
	test("inbound mail routes read the domain changed in the running settings panel", async () => {
		t = await createTestApp();
		const alex = await t.signUp("mail-admin@northport.dev");
		await claimAdmin(alex);
		const org = await t.createOrg(alex, "Live mail");
		expect((await alex.put("/v1/admin/instance-settings/INBOUND_MAIL_DOMAIN", { value: "mail.northport.dev" })).status).toBe(200);
		expect(await body(await alex.get(`/v1/orgs/${org}/inbox/sources`))).toMatchObject({ domain: "mail.northport.dev" });
		const made = await alex.post(`/v1/orgs/${org}/inbox/sources`, { name: "Live support", address: "support" });
		expect(made.status).toBe(200);
		expect(await body(made)).toMatchObject({ address: "support@mail.northport.dev" });
	});

	test("an admin sets them in the panel: stored, applied to the running API, back to the default when cleared", async () => {
		t = await createTestApp();
		const alex = await t.signUp("alex@northport.dev");
		await claimAdmin(alex);
		const sam = await t.signUp("sam@northport.dev");
		expect((await sam.get("/v1/admin/instance-settings")).status).toBe(403);

		const before = (await body(await alex.get("/v1/admin/instance-settings"))).settings as Row[];
		// With nothing stored each one is what the environment (or its default) says: nothing to migrate.
		expect(before.find((s) => s.key === "AUTOMATIONS_ENGINE")).toMatchObject({ value: t.deps.env.AUTOMATIONS_ENGINE, source: "default" });
		expect(before.find((s) => s.key === "YARD_SYNC_V2")).toMatchObject({ value: String(t.deps.env.YARD_SYNC_V2) });

		const set = await alex.put("/v1/admin/instance-settings/AUTOMATIONS_ENGINE", { value: "on" });
		expect(set.status).toBe(200);
		expect(await body(set)).toMatchObject({ key: "AUTOMATIONS_ENGINE", value: "on", source: "panel", restart: false });
		expect(t.deps.env.AUTOMATIONS_ENGINE).toBe("on");
		const [row] = await t.deps.db.select().from(setting).where(eq(setting.key, `${INSTANCE_SETTING_PREFIX}AUTOMATIONS_ENGINE`));
		expect(row?.value).toEqual({ text: "on" });

		// Lists are written as the variable would be.
		await alex.put("/v1/admin/instance-settings/NEW_WORKSPACE_MODS", { value: "jira, local-models" });
		expect(t.deps.env.NEW_WORKSPACE_MODS).toEqual(["jira", "local-models"]);

		// A value the variable would not take is refused; so is a key that is not a setting.
		expect((await alex.put("/v1/admin/instance-settings/AUTOMATIONS_ENGINE", { value: "maybe" })).status).toBe(400);
		expect((await alex.put("/v1/admin/instance-settings/DATABASE_URL", { value: "postgres://x" })).status).toBe(404);

		// A setting that needs a restart is stored but leaves the running API alone.
		const layout = await body(await alex.put("/v1/admin/instance-settings/LAYOUT_V2_MOVE", { value: "rehearse" }));
		expect(layout).toMatchObject({ value: "rehearse", source: "panel", restart: true });
		expect(t.deps.env.LAYOUT_V2_MOVE).toBe("on");

		// Cleared: the default again, and the row is gone.
		await alex.put("/v1/admin/instance-settings/AUTOMATIONS_ENGINE", { value: "" });
		expect(t.deps.env.AUTOMATIONS_ENGINE).toBe("off");
		expect(await t.deps.db.select().from(setting).where(eq(setting.key, `${INSTANCE_SETTING_PREFIX}AUTOMATIONS_ENGINE`))).toEqual([]);
	});

	test("read once at boot where the variable is unset; a variable that is set wins and the panel cannot change it", async () => {
		t = await createTestApp();
		const db = t.deps.db;
		const none = {};
		await updateInstanceSetting(loadEnv(none), db, "YARD_SYNC_V2", "false", none);
		await updateInstanceSetting(loadEnv(none), db, "INBOUND_MAIL_DOMAIN", "mail.northport.dev", none);

		const booted = await withInstanceSettings(loadEnv(none), db, none);
		expect(booted.YARD_SYNC_V2).toBe(false);
		expect(booted.INBOUND_MAIL_DOMAIN).toBe("mail.northport.dev");

		const source = { YARD_SYNC_V2: "true" };
		const overridden = await withInstanceSettings(loadEnv(source), db, source);
		expect(overridden.YARD_SYNC_V2).toBe(true);
		expect(overridden.INBOUND_MAIL_DOMAIN).toBe("mail.northport.dev");
		expect((await listInstanceSettings(overridden, db, source)).find((s) => s.key === "YARD_SYNC_V2")).toMatchObject({ value: "true", source: "env", updatedAt: null });
		await expect(updateInstanceSetting(overridden, db, "YARD_SYNC_V2", "false", source)).rejects.toMatchObject({ status: 409 });
	});

	test("an env handed to the API is where its values come from: the labels read it, not this process's environment", async () => {
		t = await createTestApp();
		const db = t.deps.db;
		const before = process.env.CHAT_TERMINAL_AGENTS;
		process.env.CHAT_TERMINAL_AGENTS = "claude";
		try {
			const handed = loadEnv({ AUTOMATIONS_ENGINE: "on" });
			// As bootApi reads it: nothing else is asked for.
			const booted = await withInstanceSettings(handed, db, envSourceOf(handed));
			const list = await listInstanceSettings(booted, db);
			expect(list.find((s) => s.key === "AUTOMATIONS_ENGINE")).toMatchObject({ value: "on", source: "env" });
			expect(list.find((s) => s.key === "NEW_WORKSPACE_MODS")).toMatchObject({ source: "default" });
			// Set in this process only: not in the handed env, so the panel may set it.
			expect(list.find((s) => s.key === "CHAT_TERMINAL_AGENTS")).toMatchObject({ source: "default" });
			await updateInstanceSetting(booted, db, "CHAT_TERMINAL_AGENTS", "codex");
			expect((await listInstanceSettings(booted, db)).find((s) => s.key === "CHAT_TERMINAL_AGENTS")).toMatchObject({ value: "codex", source: "panel" });
			await expect(updateInstanceSetting(booted, db, "AUTOMATIONS_ENGINE", "off")).rejects.toMatchObject({ status: 409 });
		} finally {
			if (before === undefined) delete process.env.CHAT_TERMINAL_AGENTS;
			else process.env.CHAT_TERMINAL_AGENTS = before;
		}
	});
});
