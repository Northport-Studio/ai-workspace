import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Authenticator-app codes (RFC 6238): HMAC-SHA1 over 30-second steps, six
 * digits, which is what every authenticator app does by default.
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(data: Uint8Array): string {
	let bits = 0;
	let value = 0;
	let out = "";
	for (const byte of data) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			out += ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
	return out;
}

export function base32Decode(text: string): Buffer {
	const clean = text.toUpperCase().replace(/[^A-Z2-7]/g, "");
	let bits = 0;
	let value = 0;
	const out: number[] = [];
	for (const char of clean) {
		value = (value << 5) | ALPHABET.indexOf(char);
		bits += 5;
		if (bits >= 8) {
			out.push((value >>> (bits - 8)) & 255);
			bits -= 8;
		}
	}
	return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(randomBytes(20));

export function totpCode(secret: string, at = Date.now(), step = 30): string {
	const counter = Buffer.alloc(8);
	counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / step)));
	const mac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
	const offset = mac[mac.length - 1]! & 0xf;
	const number = ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
	return String(number % 1_000_000).padStart(6, "0");
}

/** True when `code` is the code for now, or for the step before or after (clocks drift). */
export function verifyTotp(secret: string, code: string, at = Date.now()): boolean {
	const given = Buffer.from(code.replace(/\s/g, ""));
	if (given.length !== 6) return false;
	for (const drift of [-1, 0, 1]) {
		const expected = Buffer.from(totpCode(secret, at + drift * 30_000));
		if (timingSafeEqual(expected, given)) return true;
	}
	return false;
}

export function otpauthUrl(secret: string, account: string, issuer = "Yard"): string {
	return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** Ten one-time codes like `k3f9-x2qa`, for when the phone is not at hand. */
export function newRecoveryCodes(): string[] {
	return Array.from({ length: 10 }, () => {
		const raw = base32Encode(randomBytes(5)).toLowerCase().slice(0, 8);
		return `${raw.slice(0, 4)}-${raw.slice(4)}`;
	});
}
