// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { AutomationDetail, ChatAttachment } from "@yard/shared/contract";
import { AttachedThings } from "./attached.svelte.ts";

const card: ChatAttachment = { kind: "automation", objectId: "o1", id: "a1", key: null, title: "Rain alert", state: "draft" };
const flow = (over: object) => ({ id: "a1", title: "Rain alert", description: null, draft: true, enabled: false, triggers: [], problems: [], needs: [], inputs: [], flow: { steps: [] }, ...over }) as unknown as AutomationDetail;
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup(start: AutomationDetail | null) {
	let now = start;
	const done: string[] = [];
	const things = new AttachedThings({
		place: () => ({ project: "p1", org: "acme", scope: "SHED" }),
		notify: (t) => done.push(t),
		client: {
			automation: async () => now ?? Promise.reject(Object.assign(new Error("gone"), { status: 404 })),
			item: async () => null,
			setEnabled: async () => void (now = flow({ ...now, draft: false, enabled: true })),
			run: async () => done.push("run"),
			setSecret: async (_p, name) => void (now = flow({ ...now, needs: [], set: name })),
			follow: () => () => {},
		},
	});
	return { things, done, set: (next: AutomationDetail | null) => void (now = next) };
}

test("a drafted automation: empty, then needing a secret, then ready, then on", async () => {
	const { things, set, done } = setup(flow({}));
	expect(things.view(card).badge?.label).toBe("Draft, off");
	things.show(card);
	await settle();
	expect(things.view(card)).toMatchObject({ canTurnOn: false, detail: "Nothing in it yet" });
	set(flow({ flow: { steps: [{}, {}] }, needs: ["HOOK"] }));
	things.refresh();
	await settle();
	expect(things.view(card)).toMatchObject({ needs: ["HOOK"], href: "/acme/SHED/automations/a1" });
	await things.saveSecret(things.view(card), "HOOK", "x");
	await settle();
	expect(things.view(card)).toMatchObject({ needs: [], canTurnOn: true, canRun: false });
	await things.turnOn(things.view(card));
	await settle();
	expect(things.view(card)).toMatchObject({ badge: { label: "On" }, canTurnOn: false, canRun: true });
	expect(done).toEqual(["HOOK is set", "Rain alert is on"]);
});

test("a deleted one says so and offers nothing", async () => {
	const { things } = setup(null);
	things.show(card);
	await settle();
	expect(things.view(card)).toMatchObject({ gone: true, href: null, canTurnOn: false });
});
