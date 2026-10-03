import { describe, expect, test } from "bun:test";
import { base32Decode, base32Encode, totpCode, verifyTotp } from "./totp.ts";

describe("authenticator codes", () => {
	// RFC 6238 appendix B, SHA-1, with the 20-byte ASCII secret "12345678901234567890" (6-digit truncation).
	const secret = base32Encode(Buffer.from("12345678901234567890"));

	test("match the RFC's test vectors", () => {
		expect(totpCode(secret, 59_000)).toBe("287082");
		expect(totpCode(secret, 1111111109_000)).toBe("081804");
		expect(totpCode(secret, 1234567890_000)).toBe("005924");
		expect(totpCode(secret, 2000000000_000)).toBe("279037");
		expect(base32Decode(secret).toString()).toBe("12345678901234567890");
	});

	test("accept the neighbouring step and nothing else", () => {
		const now = 1234567890_000;
		expect(verifyTotp(secret, totpCode(secret, now - 30_000), now)).toBe(true);
		expect(verifyTotp(secret, totpCode(secret, now + 30_000), now)).toBe(true);
		expect(verifyTotp(secret, totpCode(secret, now - 90_000), now)).toBe(false);
		expect(verifyTotp(secret, "12345", now)).toBe(false);
	});
});
