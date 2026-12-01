// The most recent location the browser gave My Page (the live map watches it all the time). A check-in or check-out can
// use it when it is only seconds old, instead of asking the device for a brand new reading, which on a laptop often
// times out even though a perfectly good fix arrived a moment ago.
export type LiveFix = { latitude: number; longitude: number; accuracy: number; at: number };

let latest: LiveFix | null = null;

export function setLiveFix(fix: { latitude: number; longitude: number; accuracy: number }) {
  latest = { ...fix, at: Date.now() };
}

/** The last fix if it is at most `maxAgeMs` old, else null. */
export function getRecentFix(maxAgeMs: number): LiveFix | null {
  return latest && Date.now() - latest.at <= maxAgeMs ? latest : null;
}
