/** The `secret` of an authenticator setup in groups of four, as people type it into an app. */
export const groupSecret = (secret: string): string => secret.replace(/\s+/g, "").replace(/(.{4})(?=.)/g, "$1 ");
