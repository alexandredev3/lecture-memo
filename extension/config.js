// The companion server in ../server. If you change its PORT, change it here and in manifest.json.
export const SERVER_URL = "http://127.0.0.1:8787";

export async function api(path, init = {}) {
  const res = await fetch(`${SERVER_URL}${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
  return body;
}

export function postJson(path, data) {
  return api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** YouTube links carry a start time (`t`), so rewatching there needs no access to the page. */
export function isYouTube(url) {
  return /(^|\.)youtube\.com$/.test(url.hostname) || url.hostname === "youtu.be";
}

export function pagePath(page, options = {}) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(options)) {
    if (value !== null && value !== undefined && value !== false) query.set(name, value === true ? "1" : String(value));
  }
  return query.size > 0 ? `${page}?${query}` : page;
}

export function quizPath(sessionId, options = {}) {
  return pagePath("quiz.html", { session: sessionId, ...options });
}

export function lectureKey(href) {
  try {
    const url = new URL(href);
    if (url.hostname === "youtu.be") return `youtube:${url.pathname.slice(1)}`;
    if (/(^|\.)youtube\.com$/.test(url.hostname)) return `youtube:${url.searchParams.get("v") ?? url.pathname}`;
    return url.origin + url.pathname;
  } catch {
    return href;
  }
}

/** Sends a message to the service worker and turns `{ error }` replies into exceptions. */
export async function toBackground(message) {
  const reply = await chrome.runtime.sendMessage({ target: "background", ...message });
  if (reply?.error) throw new Error(reply.error);
  return reply;
}
