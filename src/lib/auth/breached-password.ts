/**
 * Checks whether a password has appeared in a known data breach,
 * using the Have I Been Pwned Pwned Passwords API with k-anonymity:
 * only the first 5 characters of the password's SHA-1 hash are sent
 * to the API — the full password, and even the full hash, never
 * leaves this server. The API returns the list of hash suffixes
 * starting with that prefix, and the match is done locally.
 *
 * Server-side only: called from the sign-up / password-reset server
 * actions, never from the browser.
 *
 * If the API cannot be reached (network error, timeout), this
 * returns false — failing open — so a temporary outage at HIBP
 * does not lock users out of signing up. The length/complexity
 * policy still applies in that case.
 */
export async function isPasswordBreached(password: string): Promise<boolean> {
  try {
    const buffer = await crypto.subtle.digest(
      "SHA-1",
      new TextEncoder().encode(password)
    );
    const hash = Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    const prefix = hash.slice(0, 5);
    const suffix = hash.slice(5);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
      const response = await fetch(
        `https://api.pwnedpasswords.com/range/${prefix}`,
        { signal: controller.signal, headers: { "Add-Padding": "true" } }
      );
      if (!response.ok) return false;
      const body = await response.text();
      return body
        .split("\n")
        .some((line) => line.split(":")[0]?.trim() === suffix);
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return false;
  }
}
