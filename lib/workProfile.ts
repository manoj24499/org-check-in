/**
 * Department / job title are free text. Trims, collapses spaces, and capitalises the first letter of each word that is
 * all lower case ("backend developer" becomes "Backend Developer") while leaving anything already mixed or upper
 * case alone ("QA", "AI Solutions"). Returns null when it isn't 2 to 80 characters.
 */
export function cleanWorkField(raw: string): string | null {
  const text = raw.replace(/\s+/g, " ").trim();
  if (text.length < 2 || text.length > 80) return null;
  return text
    .split(" ")
    .map((w) => (w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}
