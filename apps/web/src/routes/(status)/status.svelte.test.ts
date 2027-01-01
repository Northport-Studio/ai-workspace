// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";

/** What the fake API answers next, by method; each call is recorded. */
type Answer = { status: number; data?: unknown; error?: { error: string; code?: string } } | Promise<never>;
const answers: { GET: Answer[]; POST: Answer[] } = { GET: [], POST: [] };
const calls: { method: string; path: string; init: unknown }[] = [];

const realApi = await import("#lib/api.ts");

/**
 * The client's result shape: `unwrap` reads `data`, `error` and `response`. With nothing queued the call answers 404
 * rather than throwing: bun keeps a module mock for the whole run, so other test files reach this fake too.
 */
function reply(method: "GET" | "POST", path: string, init: unknown) {
	const next = answers[method].shift() ?? { status: 404, error: { error: "not_found" } };
	calls.push({ method, path, init });
	if (next instanceof Promise) return next;
	const ok = next.status < 400;
	return Promise.resolve({ data: ok ? next.data : undefined, error: ok ? undefined : (next.error ?? { error: "failed" }), response: new Response(null, { status: next.status }) });
}

mock.module("#lib/api.ts", () => ({
	...realApi,
	api: { GET: (path: string, init: unknown) => reply("GET", path, init), POST: (path: string, init: unknown) => reply("POST", path, init) },
}));
const { statusPage, statusIncident, SubscribeForm } = await import("./status.svelte.ts");

function reset() {
	answers.GET.length = 0;
	answers.POST.length = 0;
	calls.length = 0;
}

describe("a public status answer", () => {
	test("loads by slug and keeps what was shown when a refresh fails", async () => {
		reset();
		const view = statusPage();
		answers.GET.push({ status: 200, data: { page: { slug: "acme" } } });
		await view.load("acme");
		expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/status/{slug}", init: { params: { path: { slug: "acme" } } } });
		expect(view.data).toEqual({ page: { slug: "acme" } } as never);
		expect(view.loading).toBe(false);

		answers.GET.push({ status: 500, error: { error: "boom" } });
		await view.load("acme");
		expect(view.data).toEqual({ page: { slug: "acme" } } as never);
		expect(view.error).toBeNull();
	});

	test("a page that is not there says so, and a network failure asks to try again", async () => {
		reset();
		const view = statusPage();
		answers.GET.push({ status: 404, error: { error: "not found", code: "not_found" } });
		await view.load("nope");
		expect(view.data).toBeNull();
		expect(view.error).toEqual({ status: 404, message: "This status page does not exist or is not published." });

		const other = statusPage();
		answers.GET.push(Promise.reject(new Error("offline")));
		await other.load("acme");
		expect(other.error?.status).toBe(0);
	});

	test("an answer for a slug no longer shown is dropped", async () => {
		reset();
		const view = statusIncident();
		let release: (value: unknown) => void = () => {};
		const slow = new Promise((resolve) => (release = resolve));
		answers.GET.push(slow as never, { status: 200, data: { incident: { id: "b" } } });
		const first = view.load("acme", "a");
		await view.load("acme", "b");
		release({ data: { incident: { id: "a" } }, error: undefined, response: new Response(null, { status: 200 }) });
		await first;
		expect(calls.map((c) => (c.init as { params: { path: unknown } }).params.path)).toEqual([
			{ slug: "acme", id: "a" },
			{ slug: "acme", id: "b" },
		]);
		expect(view.data).toEqual({ incident: { id: "b" } } as never);
		expect(view.loading).toBe(false);
	});
});

describe("the subscribe form", () => {
	test("an address that is not one is refused before anything is sent", async () => {
		reset();
		const form = new SubscribeForm();
		form.email = "not an email";
		await form.submit("acme");
		expect(form.error).toBe("Enter an email address.");
		expect(calls).toHaveLength(0);
	});

	test("a subscribe shows the API's message and clears the field", async () => {
		reset();
		const form = new SubscribeForm();
		form.email = "  me@example.com ";
		answers.POST.push({ status: 200, data: { message: "Check your inbox to confirm." } });
		await form.submit("acme");
		expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/status/{slug}/subscribe", init: { params: { path: { slug: "acme" } }, body: { email: "me@example.com" } } });
		expect(form.done).toBe("Check your inbox to confirm.");
		expect(form.email).toBe("");
		expect(form.error).toBeNull();
		expect(form.busy).toBe(false);
	});

	test("too many attempts gets its own sentence; other failures show the API's", async () => {
		reset();
		const form = new SubscribeForm();
		form.email = "me@example.com";
		answers.POST.push({ status: 429, error: { error: "rate limited", code: "rate_limited" } });
		await form.submit("acme");
		expect(form.error).toBe("Too many attempts from here. Try again later.");
		expect(form.done).toBeNull();
		expect(form.email).toBe("me@example.com");

		answers.POST.push({ status: 400, error: { error: "Subscriptions are off for this page.", code: "bad_request" } });
		await form.submit("acme");
		expect(form.error).toBe("Subscriptions are off for this page.");
	});
});
