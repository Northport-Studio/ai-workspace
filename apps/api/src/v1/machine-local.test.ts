/**
 * What a machine does on its own side (since 0.74.0): Wake-on-LAN sent through another machine on its network, with a
 * clear refusal when it can't be done; Keep on this Mac (a path pinned on one machine, sent as its keep list); Reveal
 * on the caller's own desktop only; and a photo's source machine and place.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { FileCopies, PhotoList } from "@yard/shared/contract";
import { FILES_REVEAL_FEATURE, MACHINE_WAKE_FEATURE, type RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { machine, machinePin, photo } from "../db/schema/index.ts";
import { placeOf } from "../lib/places.ts";
import { caps, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { storagePolicy, wakePlan } from "./machines.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let outsider: TestUser;
let orgId: string;
let wsId: string;
let homeId: string;
let laptopId: string;
let desktopId: string;
const online = new Set<string>();
const live = new Map<string, RunnerCapabilities>();
const calls: { runner: string; method: string; params: Record<string, unknown> }[] = [];
const wake = { mac: "aa:bb:cc:dd:ee:ff", broadcast: "192.168.1.255" };
const withWake = (extra: Partial<RunnerCapabilities> = {}): RunnerCapabilities => ({ ...caps, wake, features: [MACHINE_WAKE_FEATURE], ...extra });

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@local.dev", "Owner");
	orgId = await t.createOrg(owner, "Local");
	member = await t.addMember(owner, orgId, "member@local.dev", "Member");
	outsider = await t.signUp("outsider@local.dev");
	homeId = await t.addRunner(orgId, { name: "studio", capabilities: withWake() });
	wsId = await t.addWorkspace(orgId, owner, { slug: "site", name: "Site", runnerId: homeId });
	const [laptop] = await t.deps.db.insert(machine).values({ scope: "personal", ownerId: member.id, name: "member-mbp", tokenHash: "h-mbp", capabilities: withWake({ wake: { mac: "11:22:33:44:55:66", broadcast: "192.168.1.255" } }) }).returning();
	laptopId = laptop!.id;
	const [desk] = await t.deps.db.insert(machine).values({ scope: "personal", ownerId: owner.id, name: "owner-desk", tokenHash: "h-desk", capabilities: caps }).returning();
	desktopId = desk!.id;
	const { links } = t.deps;
	links.isOnline = (id: string) => online.has(id);
	links.capabilities = (id: string) => live.get(id) ?? null;
	links.call = (async (runner: string, method: string, params: Record<string, unknown>) => {
		calls.push({ runner, method, params });
		if (method === "machine.wake") return { sent: 2 };
		if (method === "files.reveal") return { shown: true };
		return { ok: true };
	}) as never;
}, 60_000);
afterAll(() => t.close());

describe("wake", () => {
	const m = (id: string, kind: "computer" | "box" | "phone", capabilities: RunnerCapabilities | null) => ({ id, name: id, displayName: null, kind, capabilities });
	test("each refusal says why", () => {
		const none = () => false;
		expect(() => wakePlan(m("p", "phone", withWake()), [], none)).toThrow(/phone/);
		expect(() => wakePlan(m("b", "box", withWake()), [], none)).toThrow(/run needs it/);
		expect(() => wakePlan(m("a", "computer", withWake()), [], (id) => id === "a")).toThrow(/already awake/);
		expect(() => wakePlan(m("a", "computer", caps), [], none)).toThrow(/0\.74\.0/);
		// A waker on another network, or one too old to send the packet, does not count.
		const elsewhere = m("w", "computer", withWake({ wake: { mac: "00:11:22:33:44:55", broadcast: "10.0.0.255" } }));
		const old = m("o", "computer", { ...withWake(), features: [] });
		expect(() => wakePlan(m("a", "computer", withWake()), [elsewhere, old], (id) => id !== "a")).toThrow(/No other machine/);
		const near = m("n", "computer", withWake({ wake: { mac: "00:11:22:33:44:56", broadcast: wake.broadcast } }));
		expect(wakePlan(m("a", "computer", withWake()), [elsewhere, old, near], (id) => id !== "a")).toMatchObject({ via: { id: "n" }, mac: wake.mac, broadcast: wake.broadcast });
	});

	test("an owner wakes their laptop through the studio machine on the same network", async () => {
		online.add(homeId);
		calls.length = 0;
		const res = await member.post(`/v1/runners/${laptopId}/wake`, { org: orgId });
		expect(res.status).toBe(200);
		expect(((await res.json()) as { via: { id: string } }).via.id).toBe(homeId);
		expect(calls).toEqual([{ runner: homeId, method: "machine.wake", params: { mac: "11:22:33:44:55:66", broadcast: "192.168.1.255" } }]);
		online.delete(homeId);
		const alone = await member.post(`/v1/runners/${laptopId}/wake`, { org: orgId });
		expect([alone.status, ((await alone.json()) as { code: string }).code]).toEqual([409, "no_waker"]);
	});

	test("someone else's machine is refused, and another org's is not found", async () => {
		expect((await owner.post(`/v1/runners/${laptopId}/wake`, { org: orgId })).status).toBe(403);
		expect((await outsider.post(`/v1/runners/${laptopId}/wake`, { org: orgId })).status).toBe(404);
	});
});

describe("keep on this machine", () => {
	test("the pins go to the runner as its keep list", () => {
		expect(storagePolicy("on_demand", { kept: false, freeBytes: null, warnGb: 20, keepDays: 14, openedAt: null, pins: ["photos/2026"] }).keep).toEqual(["photos/2026"]);
		expect(storagePolicy("on_demand", { kept: true, freeBytes: null, warnGb: 20, keepDays: 14, openedAt: null, pins: ["a"] })).toEqual({ mode: "full", keep: ["a"] });
	});

	test("a member keeps a folder on their laptop: it shows in the copies and the laptop fetches it", async () => {
		online.add(laptopId);
		expect((await member.patch(`/v1/runners/${laptopId}/storage`, { org: orgId, mode: "on_demand" })).status).toBe(200);
		calls.length = 0;
		const res = await member.put(`/v1/projects/${wsId}/files/keep`, { machineId: laptopId, path: "photos/2026", keep: true });
		expect(res.status).toBe(200);
		const got = (await res.json()) as FileCopies;
		expect(got.pins).toEqual([{ machineId: laptopId, path: "photos/2026" }]);
		const copies = (await (await member.get(`/v1/projects/${wsId}/files/copies?path=photos/2026/a.jpg`)).json()) as FileCopies;
		expect(copies.copies.find((c) => c.machineId === laptopId)).toMatchObject({ state: "pinned", label: "Kept on this machine" });
		expect(calls[0]).toMatchObject({ runner: laptopId, method: "sync.pull", params: { workspaceId: wsId, policy: { keep: ["photos/2026"] } } });
		// Keeping it twice is the same pin; letting go removes it and lets the files go.
		await member.put(`/v1/projects/${wsId}/files/keep`, { machineId: laptopId, path: "photos/2026", keep: true });
		expect(await t.deps.db.select().from(machinePin).where(eq(machinePin.machineId, laptopId))).toHaveLength(1);
		calls.length = 0;
		const off = (await (await member.put(`/v1/projects/${wsId}/files/keep`, { machineId: laptopId, path: "photos/2026", keep: false })).json()) as FileCopies;
		expect(off.pins).toEqual([]);
		expect(calls[0]).toMatchObject({ method: "sync.evict", params: { policy: { keep: [] } } });
		online.delete(laptopId);
	});

	test("only on your own machine (or an org machine as an admin)", async () => {
		expect((await owner.put(`/v1/projects/${wsId}/files/keep`, { machineId: laptopId, path: "photos", keep: true })).status).toBe(404);
		expect((await member.put(`/v1/projects/${wsId}/files/keep`, { machineId: homeId, path: "photos", keep: true })).status).toBe(403);
		expect((await owner.put(`/v1/projects/${wsId}/files/keep`, { machineId: homeId, path: "photos", keep: true })).status).toBe(200);
	});
});

describe("reveal", () => {
	test("only on the caller's own desktop, online and new enough", async () => {
		const reveal = (who: TestUser, machineId: string) => who.post(`/v1/projects/${wsId}/files/reveal`, { machineId, path: "photos/a.jpg" });
		expect((await reveal(owner, laptopId)).status).toBe(404);
		const offline = await reveal(owner, desktopId);
		expect([offline.status, ((await offline.json()) as { code: string }).code]).toEqual([409, "runner_offline"]);
		online.add(desktopId);
		live.set(desktopId, { ...caps, features: [] });
		expect(((await (await reveal(owner, desktopId)).json()) as { code: string }).code).toBe("not_desktop");
		live.set(desktopId, { ...caps, desktop: true, features: [FILES_REVEAL_FEATURE] });
		calls.length = 0;
		const ok = await reveal(owner, desktopId);
		expect(ok.status).toBe(200);
		expect(calls).toEqual([{ runner: desktopId, method: "files.reveal", params: { workspaceId: wsId, path: "photos/a.jpg" } }]);
		online.delete(desktopId);
	});
});

describe("photos", () => {
	test("a place from GPS, offline: the nearest town in reach, none far from all", () => {
		expect(placeOf(60.3913, 5.3221)).toBe("Bergen, Norway");
		expect(placeOf(59.95, 10.8)).toBe("Oslo, Norway");
		expect(placeOf(0, -140)).toBeNull();
		expect(placeOf(null, 5)).toBeNull();
		expect(placeOf(95, 5)).toBeNull();
	});

	test("the list says which machine a photo came from and where it was taken", async () => {
		await t.deps.db.insert(photo).values({ orgId, projectId: wsId, path: "photos/coffee.jpg", sha256: "1".repeat(64), takenAt: new Date("2026-12-30T10:00:00Z"), exif: { gps: { lat: 60.39, lon: 5.32 } }, sourceMachineId: laptopId });
		const list = (await (await owner.get(`/v1/projects/${wsId}/photos`)).json()) as PhotoList;
		expect(list.photos.find((p) => p.path === "photos/coffee.jpg")).toMatchObject({ source: { id: laptopId, name: "member-mbp", kind: "computer" }, place: "Bergen, Norway" });
	});
});
