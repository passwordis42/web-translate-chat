import type { Lang, RemoteMessage } from "./logic";

/** 已有环境的默认 HTTP 域名。网关路径约定为 /web-translate-chat，路径不透传。 */
export const RELAY_BASE =
  "https://yishengstudio-001-d7d9opfc0d2452-1511649837.ap-shanghai.app.tcloudbase.com/web-translate-chat";

export const POLL_INTERVAL_MS = 2000;

export type SendResult =
  | { ok: true; seq: number; createdAt: string; duplicate: boolean }
  | { ok: false };

export type PollResult = { ok: true; messages: RemoteMessage[] } | { ok: false };

export type CursorResult = { ok: true; seq: number } | { ok: false };

export type TranslateResult =
  | { ok: true; message: RemoteMessage }
  | { ok: false };

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function asMessage(value: unknown): RemoteMessage | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<RemoteMessage> & { translation?: RemoteMessage["translation"] };
  if (typeof row.id !== "string" || typeof row.seq !== "number" || typeof row.text !== "string") return null;
  if (typeof row.createdAt !== "string") return null;
  const authorName = typeof row.authorName === "string" && row.authorName.trim() ? row.authorName.trim() : null;
  return {
    id: row.id,
    seq: row.seq,
    text: row.text,
    createdAt: row.createdAt,
    translation: row.translation ?? null,
    authorName,
  };
}

export async function postMessage(
  groupCode: string,
  id: string,
  text: string,
  authorName: string | null,
): Promise<SendResult> {
  try {
    const response = await fetch(`${RELAY_BASE}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupCode, id, text, authorName }),
    });
    if (!response.ok) return { ok: false };
    const data = (await readJson(response)) as { message?: unknown; duplicate?: boolean } | null;
    const message = asMessage(data?.message);
    if (!message) return { ok: false };
    return { ok: true, seq: message.seq, createdAt: message.createdAt, duplicate: Boolean(data?.duplicate) };
  } catch {
    return { ok: false };
  }
}

export async function markCursor(groupCode: string): Promise<CursorResult> {
  try {
    const response = await fetch(`${RELAY_BASE}/cursor?groupCode=${encodeURIComponent(groupCode)}`);
    if (!response.ok) return { ok: false };
    const data = (await readJson(response)) as { seq?: unknown } | null;
    if (!data || typeof data.seq !== "number") return { ok: false };
    return { ok: true, seq: data.seq };
  } catch {
    return { ok: false };
  }
}

export async function pollMessages(groupCode: string, after: number, targetLang: Lang): Promise<PollResult> {
  try {
    const query = new URLSearchParams({
      groupCode,
      after: String(after),
      targetLang,
    });
    const response = await fetch(`${RELAY_BASE}/messages?${query.toString()}`);
    if (!response.ok) return { ok: false };
    const data = (await readJson(response)) as { messages?: unknown } | null;
    if (!data || !Array.isArray(data.messages)) return { ok: false };
    const messages = data.messages.map(asMessage).filter((item): item is RemoteMessage => item !== null);
    return { ok: true, messages };
  } catch {
    return { ok: false };
  }
}

export async function translateOnServer(groupCode: string, id: string, targetLang: Lang): Promise<TranslateResult> {
  try {
    const response = await fetch(`${RELAY_BASE}/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupCode, id, targetLang }),
    });
    if (!response.ok) return { ok: false };
    const data = (await readJson(response)) as { message?: unknown } | null;
    const message = asMessage(data?.message);
    if (!message) return { ok: false };
    return { ok: true, message };
  } catch {
    return { ok: false };
  }
}
