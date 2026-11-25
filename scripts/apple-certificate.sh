#!/usr/bin/env bash
# Prepares the macOS signing certificate for the Tauri build (.github/workflows/desktop.yml), on the macOS runner.
#
# Tauri imports APPLE_CERTIFICATE with `security import -f pkcs12`, which only says "Unable to decode the provided
# data" when anything is off. This turns what people usually paste into the secret into one PKCS#12 that `security`
# reads, or stops with what is wrong:
#   - base64 with line breaks, spaces or quotes around it (as `base64 -i cert.p12` prints it);
#   - a PEM bundle (certificate and private key), as text or base64;
#   - a .p12 that OpenSSL 3 exported with AES and PBKDF2, which macOS's `security` cannot read;
#   - a .p12 base64-encoded twice.
# It then imports the result into a throwaway keychain and checks that it holds the signing identity.
#
# Reads APPLE_CERTIFICATE, APPLE_CERTIFICATE_PASSWORD, APPLE_SIGNING_IDENTITY, APPLE_ID, APPLE_PASSWORD and
# APPLE_TEAM_ID, and writes the values the build should use to $GITHUB_ENV. Without a certificate it can use (unset, or
# one of the problems below) it writes none of them, so the app is built unsigned and not notarized, with a warning
# that says what is wrong, instead of failing the build. APPLE_SIGNING_REQUIRED=1 makes such a certificate fail it.
set -euo pipefail

fail() {
	if [ "${APPLE_SIGNING_REQUIRED:-}" = 1 ]; then
		echo "::error title=macOS signing certificate::$*" >&2
		exit 1
	fi
	echo "::warning title=macOS signing certificate::$* The app is built unsigned and not notarized."
	exit 0
}

out="${GITHUB_ENV:?GITHUB_ENV is not set}"
work="$(mktemp -d)"
keychain="$work/check.keychain-db"
cleanup() {
	if command -v security >/dev/null 2>&1 && [ -f "$keychain" ]; then security delete-keychain "$keychain" >/dev/null 2>&1 || true; fi
	rm -rf "$work"
}
trap cleanup EXIT

# Homebrew's OpenSSL 3 when there is one (GitHub's macOS images have it); macOS's own LibreSSL reads and writes the
# legacy PKCS#12 this needs as well.
openssl=openssl
for candidate in /opt/homebrew/opt/openssl@3/bin/openssl /usr/local/opt/openssl@3/bin/openssl; do
	[ -x "$candidate" ] && { openssl="$candidate"; break; }
done

put() { # name value: one variable for the next steps, masked in the log when it is secret
	local name="$1" value="$2" mask="${3:-}"
	[ -n "$mask" ] && echo "::add-mask::$value"
	local marker="EOF_$RANDOM$RANDOM"
	printf '%s<<%s\n%s\n%s\n' "$name" "$marker" "$value" "$marker" >> "$out"
}

raw="${APPLE_CERTIFICATE:-}"
password="${APPLE_CERTIFICATE_PASSWORD:-}"
if [ -z "$(printf '%s' "$raw" | tr -d '[:space:]')" ]; then
	fail "APPLE_CERTIFICATE is not set."
fi

# Text as pasted: drop surrounding quotes, then either PEM text or base64 (line breaks and spaces removed).
text="$(printf '%s' "$raw" | sed -e 's/^[[:space:]]*["'"'"']//' -e 's/["'"'"'][[:space:]]*$//')"
if printf '%s' "$text" | grep -q -- '-----BEGIN'; then
	printf '%s\n' "$text" > "$work/input"
else
	printf '%s' "$text" | tr -d '[:space:]' > "$work/input.b64"
	not_base64="APPLE_CERTIFICATE is not base64. Set it to the output of: base64 -i DeveloperID.p12 | pbcopy"
	LC_ALL=C grep -qE '^[A-Za-z0-9+/]+=*$' "$work/input.b64" || fail "$not_base64"
	"$openssl" base64 -d -A -in "$work/input.b64" -out "$work/input" 2>/dev/null && [ -s "$work/input" ] || fail "$not_base64"
	# Encoded twice: what came out is base64 text again (every line of it, and not a PEM bundle).
	if ! LC_ALL=C grep -q -- '-----BEGIN' "$work/input" && [ "$(LC_ALL=C tr -d 'A-Za-z0-9+/=\n\r\t ' < "$work/input" | wc -c)" -eq 0 ]; then
		tr -d '[:space:]' < "$work/input" > "$work/input.b64"
		"$openssl" base64 -d -A -in "$work/input.b64" -out "$work/input" 2>/dev/null && [ -s "$work/input" ] \
			|| fail "APPLE_CERTIFICATE decodes to text that is neither a PKCS#12 file nor a PEM bundle."
	fi
fi

# Everything as PEM, so it can be written out again in a form `security` reads.
if LC_ALL=C grep -q -- '-----BEGIN' "$work/input"; then
	cp "$work/input" "$work/bundle.pem"
	if LC_ALL=C grep -q -- '-----BEGIN ENCRYPTED PRIVATE KEY-----' "$work/bundle.pem"; then
		"$openssl" pkey -in "$work/bundle.pem" -passin env:APPLE_CERTIFICATE_PASSWORD -out "$work/key.pem" 2>"$work/err" \
			|| fail "The private key in the PEM bundle of APPLE_CERTIFICATE does not open with APPLE_CERTIFICATE_PASSWORD."
		"$openssl" x509 -in "$work/bundle.pem" -out "$work/cert.pem" 2>/dev/null || true
		cat "$work/cert.pem" "$work/key.pem" > "$work/bundle.pem"
	fi
else
	export APPLE_CERTIFICATE_PASSWORD="$password"
	if ! "$openssl" pkcs12 -in "$work/input" -passin env:APPLE_CERTIFICATE_PASSWORD -nodes -out "$work/bundle.pem" 2>"$work/err" \
		&& ! "$openssl" pkcs12 -legacy -in "$work/input" -passin env:APPLE_CERTIFICATE_PASSWORD -nodes -out "$work/bundle.pem" 2>>"$work/err"; then
		if grep -qi 'mac verify\|invalid password\|bad decrypt' "$work/err"; then
			fail "APPLE_CERTIFICATE_PASSWORD does not open the PKCS#12 in APPLE_CERTIFICATE: set it to the password the .p12 was exported with."
		fi
		fail "APPLE_CERTIFICATE is not a PKCS#12 (.p12) file or a PEM bundle. Export the Developer ID Application certificate with its private key from Keychain Access as .p12, then set the secret to: base64 -i DeveloperID.p12 | pbcopy"
	fi
fi

grep -q -- '-----BEGIN CERTIFICATE-----' "$work/bundle.pem" || fail "APPLE_CERTIFICATE holds no certificate."
grep -qE -- '-----BEGIN (RSA |EC )?PRIVATE KEY-----' "$work/bundle.pem" \
	|| fail "APPLE_CERTIFICATE holds the certificate without its private key. In Keychain Access, expand the Developer ID Application certificate, select it together with its key, and export both as one .p12."

# Out again with SHA-1/3DES, the PKCS#12 `security import` reads (OpenSSL 3's default AES one it cannot), under a
# fresh password.
new_password="$("$openssl" rand -hex 24)"
export NEW_PASSWORD="$new_password"
"$openssl" pkcs12 -export -in "$work/bundle.pem" -out "$work/signing.p12" -passout env:NEW_PASSWORD \
	-certpbe PBE-SHA1-3DES -keypbe PBE-SHA1-3DES -macalg sha1 2>"$work/err" \
	|| fail "The certificate and key in APPLE_CERTIFICATE could not be written as a PKCS#12: $(head -1 "$work/err")"

identity="${APPLE_SIGNING_IDENTITY:-}"
if command -v security >/dev/null 2>&1; then
	security create-keychain -p check "$keychain" >/dev/null
	security import "$work/signing.p12" -k "$keychain" -P "$new_password" -f pkcs12 -T /usr/bin/codesign >/dev/null 2>"$work/err" \
		|| fail "macOS cannot import the certificate in APPLE_CERTIFICATE: $(head -1 "$work/err")"
	found="$(security find-identity -p codesigning "$keychain" | sed -n 's/^ *[0-9][0-9]*) [0-9A-F]\{40\} "\(.*\)".*$/\1/p')"
	[ -n "$found" ] || fail "APPLE_CERTIFICATE holds no code signing identity (a certificate with its private key, such as Developer ID Application)."
	if [ -z "$identity" ]; then
		identity="$(printf '%s\n' "$found" | head -1)"
		echo "APPLE_SIGNING_IDENTITY is not set: signing as \"$identity\", from the certificate."
	elif ! printf '%s\n' "$found" | grep -qxF -- "$identity"; then
		fail "APPLE_SIGNING_IDENTITY is \"$identity\", but the certificate in APPLE_CERTIFICATE signs as: $(printf '%s' "$found" | paste -sd ';' -). Set APPLE_SIGNING_IDENTITY to that name."
	fi
fi

put APPLE_CERTIFICATE "$("$openssl" base64 -A -in "$work/signing.p12")" mask
put APPLE_CERTIFICATE_PASSWORD "$new_password" mask
[ -n "$identity" ] && put APPLE_SIGNING_IDENTITY "$identity"
for name in APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID; do
	[ -n "${!name:-}" ] && put "$name" "${!name}"
done
echo "The signing certificate is ready${identity:+ for \"$identity\"}."
