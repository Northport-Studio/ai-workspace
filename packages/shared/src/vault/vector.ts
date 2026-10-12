/**
 * The published test vector of the vault construction. `vault.test.ts` checks it in Bun and
 * `e2e/vault-vector.test.ts` in Chromium, so browsers and runners provably seal the same bytes.
 * The keys are test keys, never used for anything else.
 */
export const VAULT_TEST_VECTOR = {
	vaultId: "vlt_0123456789abcdefghjkmnpqrs",
	recipientPkcs8: "MC4CAQAwBQYDK2VuBCIEIKcCBtIFe3EDPmsp8cppH-oru9KG_CCXbVUVurz8S16h",
	recipientPublic: "XoSIJcEhYQciJOkc_ccVYEKJBg0d5zDkdd-B-e2i4AQ",
	ephemeralPkcs8: "MC4CAQAwBQYDK2VuBCIEIIeR2PuHwcIlZNIfW-MrTQCMhBwqfy74g-S0iJ6WyFKW",
	nonce: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
	plaintext: "postgres://u:hunter2@db:5432/app",
	aad: "secret:org:org_0123456789abcdefghjkmnpqrs:insight-source:isrc_1",
	envelope:
		"yv1.vlt_0123456789abcdefghjkmnpqrs.jceQ8pgjGL2wK4K5S6hIDAqgIs7PFR5kwgYjoF6SGUc.AQIDBAUGBwgJCgsM.2D99k6W8n1tl_0BIFJnsRHnU98It2Z_XZ6l6TckhhjoWRTBcayh-3ySmZlHWbI3w",
} as const;

/** Runs the vector with the given vault module; returns what it produced, for the caller to compare. */
export async function runVaultTestVector(vault: typeof import("./index.ts")): Promise<{ envelope: string; opened: string; recipientPublic: string }> {
	const v = VAULT_TEST_VECTOR;
	const recipient = await vault.importPrivateKey(v.recipientPkcs8);
	const envelope = await vault.sealForTestVector({ id: v.vaultId, publicKey: v.recipientPublic }, v.plaintext, v.aad, { ephemeralPkcs8: v.ephemeralPkcs8, nonce: new Uint8Array(v.nonce) });
	const opened = await vault.open({ id: v.vaultId, privateKey: recipient }, v.envelope, v.aad);
	return { envelope, opened, recipientPublic: await vault.publicKeyOf(recipient) };
}
