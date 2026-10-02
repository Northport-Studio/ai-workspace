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

	test("a transport without its settings stops the API at boot", () => {
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "smtp", EMAIL_FROM: "yard@example.com" }))).toThrow(/SMTP_URL/);
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "resend", RESEND_API_KEY: "k" }))).toThrow(/EMAIL_FROM/);
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "smtp", EMAIL_FROM: "yard@example.com", SMTP_URL: "smtp://user:pass@127.0.0.1:2525" }))).not.toThrow();
	});
});
