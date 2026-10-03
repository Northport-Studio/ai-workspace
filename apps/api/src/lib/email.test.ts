import { describe, expect, test } from "bun:test";
import { loadEnv } from "../env.ts";
import { Mailer } from "./email.ts";

const env = (extra: Record<string, string>) => loadEnv({ NODE_ENV: "test", ...extra });

describe("email transports", () => {
	test("console keeps messages in the outbox and delivers nothing", async () => {
		const mailer = new Mailer(env({}));
		expect(mailer.delivers).toBe(false);
		await mailer.send({ to: "alex@northport.dev", subject: "Your code", text: "123456", kind: "verify" });
		expect(mailer.list("alex@northport.dev")).toMatchObject([{ subject: "Your code", text: "123456" }]);
	});

	test("resend posts the message with the key and the sender; a refusal is recorded, not thrown", async () => {
		const calls: { url: string; headers: Record<string, string>; body: { from: string; to: string[]; subject: string; text: string } }[] = [];
		let status = 200;
		const fetcher = (async (url: string, init: RequestInit) => {
			calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
			return new Response(status === 200 ? "{}" : "domain not verified", { status });
		}) as unknown as typeof fetch;
		const mailer = new Mailer(env({ EMAIL_TRANSPORT: "resend", EMAIL_FROM: "Yard <yard@useyard.app>", RESEND_API_KEY: "re_test_key" }), fetcher);
		expect(mailer.delivers).toBe(true);
		await mailer.send({ to: "hannah@northport.dev", subject: "You are invited", text: "https://app/invite/abc", kind: "invite" });
		expect(calls[0]).toMatchObject({ url: "https://api.resend.com/emails", headers: { authorization: "Bearer re_test_key" }, body: { from: "Yard <yard@useyard.app>", to: ["hannah@northport.dev"], subject: "You are invited" } });
		expect(mailer.list()[0]!.error).toBeUndefined();

		status = 403;
		await mailer.send({ to: "hannah@northport.dev", subject: "Again", text: "x", kind: "notify" });
		expect(mailer.list()[1]!.error).toContain("403");
	});

	test("postmark posts to a transactional stream with tracking off; refusals are recorded, a 5xx is retried once", async () => {
		const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
		const answers: Response[] = [];
		const fetcher = (async (url: string, init: RequestInit) => {
			calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
			return answers.shift() ?? new Response(JSON.stringify({ ErrorCode: 0, Message: "OK" }), { status: 200 });
		}) as unknown as typeof fetch;
		const mailer = new Mailer(env({ EMAIL_TRANSPORT: "postmark", EMAIL_FROM: "Yard <yard@useyard.app>", POSTMARK_SERVER_TOKEN: "pm_test_token" }), fetcher);
		expect(mailer.delivers).toBe(true);

		await mailer.send({ to: "hannah@northport.dev", subject: "You are invited", text: "https://app/invite/abc", kind: "invite" });
		expect(calls[0]).toMatchObject({
			url: "https://api.postmarkapp.com/email",
			headers: { "X-Postmark-Server-Token": "pm_test_token", accept: "application/json" },
			body: { From: "Yard <yard@useyard.app>", To: "hannah@northport.dev", Subject: "You are invited", TextBody: "https://app/invite/abc", MessageStream: "outbound", Tag: "invite", TrackOpens: false, TrackLinks: "None" },
		});
		expect(mailer.list()[0]!.error).toBeUndefined();

		answers.push(new Response(JSON.stringify({ ErrorCode: 406, Message: "Inactive recipient" }), { status: 422 }));
		await mailer.send({ to: "gone@northport.dev", subject: "Code", text: "123456", kind: "verify" });
		expect(calls).toHaveLength(2);
		expect(mailer.list()[1]!.error).toContain("406");

		answers.push(new Response("bad gateway", { status: 502 }));
		await mailer.send({ to: "hannah@northport.dev", subject: "Retry", text: "x", kind: "notify" });
		expect(calls).toHaveLength(4);
		expect(mailer.list()[2]!.error).toBeUndefined();
	});

	test("a transport without its settings stops the API at boot", () => {
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "postmark", EMAIL_FROM: "yard@example.com" }))).toThrow(/POSTMARK_SERVER_TOKEN/);
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "postmark", POSTMARK_SERVER_TOKEN: "t" }))).toThrow(/EMAIL_FROM/);
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "smtp", EMAIL_FROM: "yard@example.com" }))).toThrow(/SMTP_URL/);
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "resend", RESEND_API_KEY: "k" }))).toThrow(/EMAIL_FROM/);
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "smtp", EMAIL_FROM: "yard@example.com", SMTP_URL: "smtp://user:pass@127.0.0.1:2525" }))).not.toThrow();
	});
});
