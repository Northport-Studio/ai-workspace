import { describe, expect, test } from "bun:test";
import { loadEnv } from "../env.ts";
import { Mailer } from "./email.ts";
import { renderEmail } from "./email-layout.ts";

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

	const laidOut = {
		...renderEmail({ baseUrl: "https://yard.test", preheader: "Code", heading: "Your sign-in code", paragraphs: ["Enter it."], code: "123456", footer: { reason: "Because.", links: [{ label: "Manage email preferences", url: "https://yard.test/account/email" }] } }),
		headers: { "List-Unsubscribe": "<https://api.yard.test/v1/email/unsubscribe?u=usr_1&c=comments&t=x>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
	};

	test("resend and postmark send the HTML part, the text part and the headers; postmark keeps tracking off", async () => {
		const bodies: Record<string, unknown>[] = [];
		const fetcher = (async (_url: string, init: RequestInit) => {
			bodies.push(JSON.parse(String(init.body)));
			return new Response(JSON.stringify({ ErrorCode: 0 }), { status: 200 });
		}) as unknown as typeof fetch;
		const resend = new Mailer(env({ EMAIL_TRANSPORT: "resend", EMAIL_FROM: "yard@useyard.app", RESEND_API_KEY: "k" }), fetcher);
		await resend.send({ to: "alex@northport.dev", subject: "Code", kind: "verify", ...laidOut });
		expect(bodies[0]).toMatchObject({ text: laidOut.text, html: laidOut.html, headers: laidOut.headers });
		const postmark = new Mailer(env({ EMAIL_TRANSPORT: "postmark", EMAIL_FROM: "yard@useyard.app", POSTMARK_SERVER_TOKEN: "t" }), fetcher);
		await postmark.send({ to: "alex@northport.dev", subject: "Code", kind: "activity", ...laidOut });
		expect(bodies[1]).toMatchObject({
			TextBody: laidOut.text,
			HtmlBody: laidOut.html,
			Headers: [
				{ Name: "List-Unsubscribe", Value: laidOut.headers["List-Unsubscribe"] },
				{ Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
			],
			Tag: "activity",
			TrackOpens: false,
			TrackLinks: "None",
		});
		expect(laidOut.text).toContain("123456");
		expect(laidOut.html).toContain('alt="Yard"');
	});

	test("smtp sends a multipart message with the text, the HTML and the headers", async () => {
		let data = "";
		const server = Bun.listen<{ inData: boolean }>({
			hostname: "127.0.0.1",
			port: 0,
			socket: {
				open(socket) {
					socket.data = { inData: false };
					socket.write("220 fake ESMTP\r\n");
				},
				data(socket, chunk) {
					const text = chunk.toString();
					if (socket.data.inData) {
						data += text;
						if (data.endsWith("\r\n.\r\n")) {
							socket.data.inData = false;
							socket.write("250 queued\r\n");
						}
						return;
					}
					for (const line of text.split("\r\n").filter(Boolean)) {
						const verb = line.slice(0, 4).toUpperCase();
						if (verb === "EHLO" || verb === "HELO") socket.write("250 fake\r\n");
						else if (verb === "DATA") {
							socket.data.inData = true;
							socket.write("354 go ahead\r\n");
						} else if (verb === "QUIT") socket.end("221 bye\r\n");
						else socket.write("250 ok\r\n");
					}
				},
			},
		});
		try {
			const mailer = new Mailer(env({ EMAIL_TRANSPORT: "smtp", EMAIL_FROM: "yard@useyard.app", SMTP_URL: `smtp://127.0.0.1:${server.port}` }));
			await mailer.send({ to: "alex@northport.dev", subject: "Code", kind: "verify", ...laidOut });
			expect(mailer.list()[0]!.error).toBeUndefined();
			const raw = data.replace(/=\r\n/g, "");
			expect(raw).toContain("multipart/alternative");
			expect(raw).toContain("Content-Type: text/plain");
			expect(raw).toContain("Content-Type: text/html");
			expect(raw).toContain("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
			expect(raw).toContain("123456");
		} finally {
			server.stop(true);
		}
	});

	test("a transport without its settings stops the API at boot", () => {
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "postmark", EMAIL_FROM: "yard@example.com" }))).toThrow(/POSTMARK_SERVER_TOKEN/);
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "postmark", POSTMARK_SERVER_TOKEN: "t" }))).toThrow(/EMAIL_FROM/);
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "smtp", EMAIL_FROM: "yard@example.com" }))).toThrow(/SMTP_URL/);
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "resend", RESEND_API_KEY: "k" }))).toThrow(/EMAIL_FROM/);
		expect(() => new Mailer(env({ EMAIL_TRANSPORT: "smtp", EMAIL_FROM: "yard@example.com", SMTP_URL: "smtp://user:pass@127.0.0.1:2525" }))).not.toThrow();
	});
});
