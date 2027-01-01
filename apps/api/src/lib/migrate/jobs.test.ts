/** The data jobs of plan D: DM merge (DM9), secret names (DM38), and the GitHub connection copy (DM36). */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { actionSecret, alias, appEnv, conversation, conversationMember, conversationMessage, conversationReaction, githubConnection, githubIdentity, monitorEnvironment, monitorEnvVar, secret, secretName } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { resolveAlias } from "../aliases.ts";
import { dmMergeJob } from "./jobs/dm-merge.ts";
import { secretNamesJob } from "./jobs/secret-names.ts";
import { runJob } from "./run.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let orgId: string;
let wsA: string;
let wsB: string;
beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@merge.dev");
	orgId = await t.createOrg(owner, "Merge");
	member = await t.addMember(owner, orgId, "member@merge.dev");
	wsA = await t.addWorkspace(orgId, owner, { slug: "alpha", name: "Alpha" });
	wsB = await t.addWorkspace(orgId, owner, { slug: "beta", name: "Beta" });
});
afterAll(() => t.close());

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute));

async function dm(workspaceId: string, createdAt: Date, lastRead: Record<string, number>): Promise<string> {
	const [row] = await t.deps.db.insert(conversation).values({ orgId, workspaceId, kind: "dm", createdBy: owner.id, createdAt }).returning();
	await t.deps.db.insert(conversationMember).values([owner, member].map((u) => ({ conversationId: row!.id, userId: u.id, lastReadSeq: lastRead[u.id] ?? 0 })));
	return row!.id;
}

async function say(conversationId: string, seq: number, by: TestUser, body: string, minute: number): Promise<string> {
	const [row] = await t.deps.db.insert(conversationMessage).values({ conversationId, seq, userId: by.id, body, createdAt: at(minute) }).returning();
	return row!.id;
}

describe("dm-merge", () => {
	test("two workspaces' DMs between the same pair become one, in order, with reactions", async () => {
		const a = await dm(wsA, at(0), {});
		const b = await dm(wsB, at(5), {});
		// Written alternately in the two workspaces.
		const m1 = await say(a, 1, owner, "one", 1);
		await say(b, 1, member, "two", 2);
		const m3 = await say(a, 2, owner, "three", 3);
		const m4 = await say(b, 2, member, "four", 4);
		await t.deps.db.insert(conversationReaction).values([
			{ messageId: m1, userId: member.id, emoji: "👍" },
			{ messageId: m4, userId: owner.id, emoji: "🎉" },
		]);
		const reply = await t.deps.db.insert(conversationMessage).values({ conversationId: b, seq: 3, userId: owner.id, body: "re: four", threadRootId: m4, createdAt: at(6) }).returning();
		// The member read all of A (seq 2 = "three") and nothing of B.
		await t.deps.db.update(conversationMember).set({ lastReadSeq: 2 }).where(sql`${conversationMember.conversationId} = ${a} and ${conversationMember.userId} = ${member.id}`);
		// A channel and a DM with someone else are left alone.
		const solo = await t.deps.db.insert(conversation).values({ orgId, workspaceId: wsB, kind: "channel", name: "general", createdBy: owner.id }).returning();

		expect(await runJob(t.deps, dmMergeJob, orgId, "api_t")).toBe("done");

		const messages = await t.deps.db.select().from(conversationMessage).where(eq(conversationMessage.conversationId, a)).orderBy(asc(conversationMessage.seq));
		expect(messages.map((m) => [m.seq, m.body])).toEqual([
			[1, "one"],
			[2, "two"],
			[3, "three"],
			[4, "four"],
			[5, "re: four"],
		]);
		expect(messages.find((m) => m.id === reply[0]!.id)!.threadRootId).toBe(m4);
		expect(await t.deps.db.select().from(conversationMessage).where(eq(conversationMessage.conversationId, b))).toEqual([]);
		const reactions = await t.deps.db.select().from(conversationReaction).where(inArray(conversationReaction.messageId, [m1, m4]));
		expect(reactions.map((r) => r.emoji).sort()).toEqual(["🎉", "👍"].sort());
		// "three" is now seq 3: the member's read mark moved with it.
		const marks = await t.deps.db.select().from(conversationMember).where(eq(conversationMember.conversationId, a));
		expect(marks.find((m) => m.userId === member.id)!.lastReadSeq).toBe(3);
		expect(messages.find((m) => m.id === m3)!.seq).toBe(3);

		const [old] = await t.deps.db.select().from(conversation).where(eq(conversation.id, b));
		expect(old!.archivedAt).not.toBeNull();
		expect((await resolveAlias(t.deps.db, orgId, "conversation_id", b))?.id).toBe(a);
		expect((await t.deps.db.select().from(conversation).where(eq(conversation.id, solo[0]!.id)))[0]!.archivedAt).toBeNull();

		// The org DM shows in both workspaces, and asking for a DM with the same person gives it back.
		for (const ws of [wsA, wsB]) {
			const list = (await (await member.get(`/v1/workspaces/${ws}/conversations`)).json()) as { id: string }[];
			expect(list.map((c) => c.id)).toContain(a);
			expect(list.map((c) => c.id)).not.toContain(b);
		}
	});

	test("a second run merges nothing more", async () => {
		await t.deps.db.delete(alias);
		expect(await dmMergeJob.run({ deps: t.deps, scopeId: orgId, done: 0, progress: async () => {} })).toBeUndefined();
		expect(await t.deps.db.select().from(alias)).toEqual([]);
	});
});

describe("secret-names", () => {
	test("a name for every stored secret, and the sealed rows untouched", async () => {
		const [acs] = await t.deps.db.insert(actionSecret).values({ orgId, workspaceId: wsA, name: "STRIPE_KEY", scope: "workspace", empty: false }).returning();
		await t.deps.secrets.put("org", orgId, `action-secret:${acs!.id}`, "sk_test_value");
		const [env] = await t.deps.db.insert(appEnv).values({ orgId, workspaceId: wsA, scope: "workspace", name: "DATABASE_URL", secret: true }).returning();
		await t.deps.secrets.put("org", orgId, `app-env:${env!.id}`, "postgres://x");
		// A secret row nobody gave a value yet gets no name.
		await t.deps.db.insert(appEnv).values({ orgId, workspaceId: wsB, scope: "workspace", name: "UNSET", secret: true });
		const [menv] = await t.deps.db.insert(monitorEnvironment).values({ orgId, workspaceId: wsB, name: "production" }).returning();
		const [mvar] = await t.deps.db.insert(monitorEnvVar).values({ environmentId: menv!.id, name: "API_TOKEN", secret: true }).returning();
		await t.deps.secrets.put("org", orgId, `monitor-env:${mvar!.id}`, "tok");
		const before = await t.deps.db.select().from(secret).orderBy(asc(secret.id));

		expect(await runJob(t.deps, secretNamesJob, orgId, "api_t")).toBe("done");
		const names = await t.deps.db.select().from(secretName).where(eq(secretName.orgId, orgId));
		expect(names.map((n) => [n.name, n.projectId, n.sealedName.split(":")[0]]).sort()).toEqual(
			[
				["API_TOKEN", wsB, "monitor-env"],
				["DATABASE_URL", wsA, "app-env"],
				["STRIPE_KEY", wsA, "action-secret"],
			].sort(),
		);
		expect(names.every((n) => n.sealedScope === "org" && n.sealedOwner === orgId && n.visibility === "owners")).toBe(true);
		expect(await t.deps.db.select().from(secret).orderBy(asc(secret.id))).toEqual(before);
		expect(await t.deps.secrets.get("org", orgId, `action-secret:${acs!.id}`)).toBe("sk_test_value");

		// Again: nothing new.
		await secretNamesJob.run({ deps: t.deps, scopeId: orgId, done: 0, progress: async () => {} });
		expect(await t.deps.db.select().from(secretName).where(eq(secretName.orgId, orgId))).toHaveLength(3);
	});
});

describe("github_connection (migration 0152)", () => {
	test("each identity is copied once, still pointing at the `github` sealed row", async () => {
		await t.deps.db.insert(githubIdentity).values({ userId: member.id, kind: "app", githubId: 4242, login: "member-gh", email: "member@merge.dev" });
		const file = readdirSync(join(import.meta.dir, "../../../drizzle")).find((f) => f.startsWith("0152_"))!;
		const copy = readFileSync(join(import.meta.dir, "../../../drizzle", file), "utf8")
			.split("--> statement-breakpoint")
			.map((s) => s.trim())
			.find((s) => s.includes('INSERT INTO "github_connection"'))!;
		expect(copy).toContain("FROM \"github_identity\"");
		await t.deps.db.execute(sql.raw(copy));
		await t.deps.db.execute(sql.raw(copy));
		const rows = await t.deps.db.select().from(githubConnection).where(eq(githubConnection.userId, member.id));
		expect(rows).toHaveLength(1);
		expect(rows[0]!.id.startsWith("ghc_")).toBe(true);
		expect(rows[0]).toMatchObject({ kind: "app", githubId: 4242, login: "member-gh", isDefault: true, secretName: "github" });
	});
});
