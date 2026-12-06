/**
 * Calendar: entries are their owner's until shared with the workspace; key dates, my due dates and mentioned days
 * are computed; an entry's mentions link both ways and the backlink shows only to people who may see the entry.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { CalendarDto, CalendarEntryDto, InboxDto, LinksDto, SearchResults, TaskDto } from "@yard/shared/contract";
import { runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

describe("calendar", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let stranger: TestUser;
	let wsId: string;
	const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
	const range = "from=2026-12-01&to=2026-12-31";

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const created = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "mia@northport.dev", role: "member" })).json()) as { url: string };
		mia = await t.signUp("mia@northport.dev", "Mia Chen");
		await mia.post(`/v1/invites/${created.url.split("/invite/")[1]}/accept`, {});
		stranger = await t.signUp("sam@elsewhere.dev", "Sam Ruiz");
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.23.0" }).returning();
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
		wsId = ws!.id;
	});
	afterAll(() => t.close());

	test("an entry is private to its owner until shared with the workspace", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/calendar/entries`, { title: "Dentist appointment", startsAt: "2026-12-16T09:00:00Z", endsAt: "2026-12-16T10:00:00Z" });
		expect(res.status).toBe(200);
		const entry = (await res.json()) as CalendarEntryDto;
		expect(entry).toMatchObject({ visibility: "private", mine: true, owner: { name: "Alex Kim" } });

		expect((await json<CalendarDto>(alex.get(`/v1/workspaces/${wsId}/calendar?${range}`))).entries.map((e) => e.title)).toEqual(["Dentist appointment"]);
		expect((await json<CalendarDto>(mia.get(`/v1/workspaces/${wsId}/calendar?${range}`))).entries).toEqual([]);
		expect((await mia.get(`/v1/calendar-entries/${entry.id}`)).status).toBe(404);
		expect((await mia.patch(`/v1/calendar-entries/${entry.id}`, { title: "Mine now" })).status).toBe(404);
		expect((await stranger.get(`/v1/workspaces/${wsId}/calendar?${range}`)).status).toBe(404);
		// Search: the owner finds it, nobody else does.
		expect((await json<SearchResults>(alex.get(`/v1/workspaces/${wsId}/search?q=Dentist`))).results.map((r) => r.ref)).toEqual([`calendar-entry:${entry.id}`]);
		expect((await json<SearchResults>(mia.get(`/v1/workspaces/${wsId}/search?q=Dentist`))).results).toEqual([]);

		const shared = await json<CalendarEntryDto>(alex.patch(`/v1/calendar-entries/${entry.id}`, { title: "Team offsite", visibility: "workspace" }));
		expect(shared.visibility).toBe("workspace");
		const seen = await json<CalendarDto>(mia.get(`/v1/workspaces/${wsId}/calendar?${range}`));
		expect(seen.entries.map((e) => [e.title, e.mine])).toEqual([["Team offsite", false]]);
		expect((await json<SearchResults>(mia.get(`/v1/workspaces/${wsId}/search?q=offsite`))).results).toHaveLength(1);
		// Shared is not editable by others; "Mine" leaves it out, "Workspace" keeps it.
		expect((await mia.patch(`/v1/calendar-entries/${entry.id}`, { title: "Mine now" })).status).toBe(403);
		expect((await json<CalendarDto>(mia.get(`/v1/workspaces/${wsId}/calendar?${range}&scope=mine`))).entries).toEqual([]);
		expect((await json<CalendarDto>(mia.get(`/v1/workspaces/${wsId}/calendar?${range}&scope=workspace`))).entries).toHaveLength(1);
		expect((await alex.post(`/v1/workspaces/${wsId}/calendar/entries`, { title: "Backwards", startsAt: "2026-12-16T10:00:00Z", endsAt: "2026-12-16T09:00:00Z" })).status).toBe(400);
		expect((await alex.delete(`/v1/calendar-entries/${entry.id}`)).status).toBe(200);
		expect((await json<CalendarDto>(mia.get(`/v1/workspaces/${wsId}/calendar?${range}`))).entries).toEqual([]);
	});

	test("a cycle's points and phases, my due dates and mentioned days show without being stored", async () => {
		await alex.post(`/v1/workspaces/${wsId}/cycles`, {
			name: "Cycle 13",
			startsOn: "2026-12-07",
			endsOn: "2026-12-31",
			phases: [
				{ id: "a", kind: "phase", name: "Build", from: "2026-12-07", to: "2026-12-20" },
				{ id: "b", kind: "point", name: "Demo", from: "2026-12-21", at: "15:00" },
			],
		});
		const mine = await json<TaskDto>(alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Ship the menu", assigneeId: alex.id, dueOn: "2026-12-18" }));
		await alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Prep", body: "Before [[date:2026-12-22]](Tue 22 Dec)" });

		const forAlex = await json<CalendarDto>(alex.get(`/v1/workspaces/${wsId}/calendar?${range}`));
		expect(forAlex.dates.filter((d) => d.kind === "phase" || d.kind === "point").map((d) => [d.kind, d.label, d.at])).toEqual([
			["phase", "Build starts", null],
			["point", "Demo", "15:00"],
		]);
		expect(forAlex.dates.find((d) => d.kind === "due")).toMatchObject({ on: "2026-12-18", label: "Ship the menu", ref: `task:${mine.id}`, detail: "T-1" });
		expect(forAlex.dates.find((d) => d.kind === "mention")).toMatchObject({ on: "2026-12-22", label: "T-2 Prep" });
		// Mia has no due dates of her own; "Mine" has no key dates.
		expect((await json<CalendarDto>(mia.get(`/v1/workspaces/${wsId}/calendar?${range}`))).dates.some((d) => d.kind === "due")).toBe(false);
		expect((await json<CalendarDto>(alex.get(`/v1/workspaces/${wsId}/calendar?${range}&scope=mine`))).dates.map((d) => d.kind)).toEqual(["due", "mention"]);
		expect((await alex.get(`/v1/workspaces/${wsId}/calendar?from=2026-01-01&to=2026-12-31`)).status).toBe(400);
	});

	test("an entry's mentions link both ways; the backlink shows only to people who may see the entry", async () => {
		const task = await json<TaskDto>(alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Menu review" }));
		const entry = await json<CalendarEntryDto>(alex.post(`/v1/workspaces/${wsId}/calendar/entries`, { title: "Review", notes: `Go through [[task:${task.id}]](T-3)`, startsAt: "2026-12-17T00:00:00Z", endsAt: "2026-12-17T23:59:00Z", allDay: true }));
		const from = await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=calendar-entry:${entry.id}`));
		expect(from.outgoing.map((l) => l.to.key)).toEqual([`task:${task.id}`]);
		const back = (who: TestUser) => json<LinksDto>(who.get(`/v1/workspaces/${wsId}/links?ref=task:${task.id}`));
		expect((await back(alex)).incoming.map((l) => l.from.key)).toEqual([`calendar-entry:${entry.id}`]);
		expect((await back(mia)).incoming).toEqual([]);
		await alex.patch(`/v1/calendar-entries/${entry.id}`, { visibility: "workspace" });
		expect((await back(mia)).incoming.map((l) => l.from.key)).toEqual([`calendar-entry:${entry.id}`]);
	});

	test("a mention of a person in a task or a calendar entry is in their Inbox, once they may see where it was made", async () => {
		const task = await json<TaskDto>(alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Pair on export", body: `With [[person:${mia.id}]](Mia)` }));
		const entry = await json<CalendarEntryDto>(alex.post(`/v1/workspaces/${wsId}/calendar/entries`, { title: "1:1", notes: `Talk to [[person:${mia.id}]](Mia)`, startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }));
		const mentions = async () => (await json<InboxDto>(mia.get(`/v1/workspaces/${wsId}/inbox?filter=mentions`))).items.map((i) => i.place.key);

		expect(await mentions()).toEqual([`task:${task.id}`]);
		await alex.patch(`/v1/calendar-entries/${entry.id}`, { visibility: "workspace" });
		expect((await mentions()).sort()).toEqual([`calendar-entry:${entry.id}`, `task:${task.id}`].sort());
		expect((await json<InboxDto>(alex.get(`/v1/workspaces/${wsId}/inbox?filter=mentions`))).items).toEqual([]);
	});
});
