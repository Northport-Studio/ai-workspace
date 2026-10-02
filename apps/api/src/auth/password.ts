const OPTIONS = { algorithm: "argon2id", memoryCost: 19456, timeCost: 2 } as const;

export const hashPassword = (password: string): Promise<string> => Bun.password.hash(password, OPTIONS);

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
	try {
		return await Bun.password.verify(password, hash);
	} catch {
		return false;
	}
}

let dummyHash: Promise<string> | undefined;

/** Burns the same time as a real verification so unknown emails are not distinguishable by timing. */
export async function dummyVerify(password: string): Promise<void> {
	dummyHash ??= hashPassword("horus-dummy-password");
	await verifyPassword(password, await dummyHash);
}
