import { describe, expect, test } from "bun:test";
import { applyRules } from "../rules.ts";
import { parseMail, stripQuoted } from "./parse.ts";
import { sanitizeHtml } from "./sanitize.ts";
import { replyAddress, threadTagOf } from "./thread.ts";

const crlf = (s: string) => s.replace(/\r?\n/g, "\r\n");

const PLAIN = crlf(`From: Ana Client <ana@client.example>
To: support@mail.yard.test
Subject: =?UTF-8?B?SGVsbG8g8J+Riw==?=
Message-ID: <m1@client.example>
Date: Tue, 29 Dec 2026 10:00:00 +0000
Content-Type: text/plain; charset=utf-8

The export button does nothing.

On Mon, someone wrote:
> old text
`);

const HTML_WITH_ATTACHMENT = crlf(`From: ana@client.example
To: "Support" <support@mail.yard.test>, bo@client.example
Cc: cy@client.example
Subject: Screens
Message-ID: <m2@client.example>
In-Reply-To: <ibm_abc@mail.yard.test>
References: <m0@client.example> <ibm_abc@mail.yard.test>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="outer"

--outer
Content-Type: multipart/alternative; boundary="alt"

--alt
Content-Type: text/plain; charset=iso-8859-1
Content-Transfer-Encoding: quoted-printable

Caf=E9 screen attached.
--alt
Content-Type: text/html; charset=utf-8

<p onclick="x()">Café <b>screen</b> <script>alert(1)</script><img src="https://track.example/p.gif"><a href="javascript:alert(1)">x</a></p>
--alt--
--outer
Content-Type: image/png; name="shot.png"
Content-Disposition: attachment; filename="shot.png"
Content-Transfer-Encoding: base64

iVBORw0KGgo=
--outer--
`);

const FORWARDED = crlf(`From: lead@client.example
To: support@mail.yard.test
Subject: Fwd: Invoice
Message-ID: <m3@client.example>
Content-Type: multipart/mixed; boundary="b"

--b
Content-Type: text/plain

See below.
--b
Content-Type: message/rfc822

From: billing@vendor.example
Subject: Invoice
Content-Type: text/plain

Pay by Friday.
--b--
`);

describe("parseMail", () => {
	test("plain mail: headers, encoded subject, body", () => {
		const m = parseMail(PLAIN);
		expect(m.from).toEqual({ name: "Ana Client", address: "ana@client.example" });
		expect(m.subject).toBe("Hello 👋");
		expect(m.messageId).toBe("m1@client.example");
		expect(m.text).toContain("export button");
		expect(stripQuoted(m.text)).not.toContain("old text");
	});

	test("multipart: charset, quoted-printable, html, attachment, threading headers", () => {
		const m = parseMail(HTML_WITH_ATTACHMENT);
		expect(m.text).toContain("Café screen");
		expect(m.html).toContain("<b>screen</b>");
		expect(m.to.map((a) => a.address)).toEqual(["support@mail.yard.test", "bo@client.example"]);
		expect(m.cc[0]!.address).toBe("cy@client.example");
		expect(m.inReplyTo).toBe("ibm_abc@mail.yard.test");
		expect(m.references).toEqual(["m0@client.example", "ibm_abc@mail.yard.test"]);
		expect(m.attachments.map((a) => [a.name, a.type, a.size])).toEqual([["shot.png", "image/png", 8]]);
	});

	test("a forwarded message is kept as text and as an attachment", () => {
		const m = parseMail(FORWARDED);
		expect(m.text).toContain("See below.");
		expect(m.text).toContain("Pay by Friday.");
		expect(m.attachments.some((a) => a.type === "message/rfc822")).toBe(true);
	});
});

describe("sanitizeHtml", () => {
	test("drops scripts, handlers, javascript links and remote images", () => {
		const out = sanitizeHtml(parseMail(new TextEncoder().encode(HTML_WITH_ATTACHMENT)).html!)!;
		expect(out).toContain("Café");
		expect(out).not.toContain("<script");
		expect(out).not.toContain("alert(1)");
		expect(out).not.toContain("onclick");
		expect(out).not.toMatch(/\ssrc="https:/);
		expect(out).toContain("data-remote-src");
		expect(out).toContain("<b>screen</b>");
	});
	test("too large is refused", () => {
		expect(sanitizeHtml(`<p>${"a".repeat(1024 * 1024 + 10)}</p>`)).toBeNull();
	});
});

describe("threading and rules", () => {
	test("the reply address carries the thread", () => {
		const a = replyAddress("support@mail.yard.test", "inb_abc123");
		expect(a).toBe("support+inb_abc123@mail.yard.test");
		expect(threadTagOf(a)).toBe("inb_abc123");
	});
	test("a sender-domain rule files into a project; the first rule setting an action wins", () => {
		const rules = [
			{ id: "r1", name: "Client", position: 0, match: { senderDomain: "client.example" }, actions: { fileIntoProject: "ws_a", label: "client" }, enabled: true },
			{ id: "r2", name: "All", position: 1, match: { source: "mail" }, actions: { fileIntoProject: "ws_b", markRead: true }, enabled: true },
		];
		const { actions, matched } = applyRules(rules, { from: "ana@sub.client.example", subject: "x", source: "mail", hasAttachment: false });
		expect(matched.map((r) => r.id)).toEqual(["r1", "r2"]);
		expect(actions).toEqual({ fileIntoProject: "ws_a", label: "client", markRead: true });
		expect(applyRules(rules, { from: "x@other.example", subject: "x", source: "mail", hasAttachment: false }).actions.fileIntoProject).toBe("ws_b");
	});
});
