/**
 * How people's names and emails are stored and shown.
 *
 * Names: every word starts with a capital letter and the rest is lowercase, whatever case it was typed in
 * ("sakthi s", "SAKTHI S" and "sAKTHI s" all become "Sakthi S"). Parts joined by a hyphen, apostrophe or dot get
 * a capital too ("mary-jane o'brien" → "Mary-Jane O'Brien", "r.k. kumar" → "R.K. Kumar"). Extra spaces are removed.
 *
 * Emails: trimmed and lowercase, so "Sakthi@Company.COM" is stored and shown as "sakthi@company.com".
 *
 * Safe to import from client components: no server-only imports.
 */

export function formatPersonName(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("en-IN")
    .replace(/(^|[\s\-'’.])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toLocaleUpperCase("en-IN"));
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
