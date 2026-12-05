import { normalizeReactions, type Lang, type Member, type Reaction, type RemoteMessage } from "./logic";

/** 已有环境的默认 HTTP 域名。网关路径约定为 /web-translate-chat，路径不透传。 */
export const RELAY_BASE =
  "https://yishengstudio-001-d7d9opfc0d2452-1511649837.ap-shanghai.app.tcloudbase.com/web-translate-chat";

export const POLL_INTERVAL_MS = 500;

/** 标签页看得见时每 500 毫秒拉一次；藏到后台就停（返回 null），切回来立刻补拉一次再接着轮询。 */
export function pollDelay(visibility: DocumentVisibilityState): number | null {
  return visibility === "visible" ? POLL_INTERVAL_MS : null;
}

export type SendResult =
  | { ok: true; seq: number; createdAt: string; duplicate: boolean }
  | { ok: false };

/** members、clearEpoch 为 null 表示云函数还是旧版本，没有返回这一项。 */
export type PollResult =
  | {
      ok: true;
      messages: RemoteMessage[];
      members: Member[] | null;
      clearEpoch: number | null;
      clearedAt: string | null;
    }
  | { ok: false };

/** unsupported：云函数还没有进群接口，不用再试。 */
export type JoinResult =
  | { ok: true; notice: RemoteMessage | null; members: Member[] }
  | { ok: false; unsupported: boolean };

export type CursorResult =
  | { ok: true; seq: number; clearEpoch: number | null; clearedAt: string | null }
  | { ok: false };

/** unsupported：云函数还没有清空接口（404）。denied：管理码不对。 */
export type ClearResult = { ok: true } | { ok: false; reason: "unsupported" | "denied" | "error" };

export type TranslateResult =
  | { ok: true; message: RemoteMessage }
  | { ok: false };

export type ReactionResult = { ok: true; reactions: Reaction[] } | { ok: false };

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
    kind: row.kind === "join" ? "join" : "text",
    reactions: Array.isArray(row.reactions) ? normalizeReactions(row.reactions) : undefined,
  };
}

function asEpoch(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

function asClearedAt(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

function asMembers(value: unknown): Member[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<Member>;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (!name) return [];
    return [{ name, joinedAt: typeof row.joinedAt === "string" ? row.joinedAt : "", you: row.you === true }];
  });
}

/** rejoin：清空后重新报到，只恢复成员，不发进群提示。 */
export async function joinGroup(
  groupCode: string,
  memberId: string,
  name: string,
  id: string,
  rejoin = false,
): Promise<JoinResult> {
  try {
    const response = await fetch(`${RELAY_BASE}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(rejoin ? { groupCode, memberId, name, id, rejoin } : { groupCode, memberId, name, id }),
    });
    if (response.status === 404) return { ok: false, unsupported: true };
    if (!response.ok) return { ok: false, unsupported: false };
    const data = (await readJson(response)) as { notice?: unknown; members?: unknown } | null;
    return { ok: true, notice: asMessage(data?.notice), members: asMembers(data?.members) ?? [] };
  } catch {
    return { ok: false, unsupported: false };
  }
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
    const data = (await readJson(response)) as { seq?: unknown; clearEpoch?: unknown; clearedAt?: unknown } | null;
    if (!data || typeof data.seq !== "number") return { ok: false };
    return { ok: true, seq: data.seq, clearEpoch: asEpoch(data.clearEpoch), clearedAt: asClearedAt(data.clearedAt) };
  } catch {
    return { ok: false };
  }
}

export async function pollMessages(
  groupCode: string,
  after: number,
  targetLang: Lang,
  memberId: string,
): Promise<PollResult> {
  try {
    const query = new URLSearchParams({
      groupCode,
      after: String(after),
      targetLang,
      memberId,
    });
    const response = await fetch(`${RELAY_BASE}/messages?${query.toString()}`);
    if (!response.ok) return { ok: false };
    const data = (await readJson(response)) as {
      messages?: unknown;
      members?: unknown;
      clearEpoch?: unknown;
      clearedAt?: unknown;
    } | null;
    if (!data || !Array.isArray(data.messages)) return { ok: false };
    const messages = data.messages.map(asMessage).filter((item): item is RemoteMessage => item !== null);
    return {
      ok: true,
      messages,
      members: asMembers(data.members),
      clearEpoch: asEpoch(data.clearEpoch),
      clearedAt: asClearedAt(data.clearedAt),
    };
  } catch {
    return { ok: false };
  }
}

/** 推送流连上时，轮询只做兜底补拉。 */
export const STREAM_SAFETY_POLL_MS = 10_000;

export type StreamState = { members: Member[] | null; clearEpoch: number | null; clearedAt: string | null };

export type StreamHandlers = {
  onReady: () => void;
  onMessages: (messages: RemoteMessage[]) => void;
  /** 某一条已经在列表里的消息，反应变了。不是一条新消息。 */
  onReactions: (messageId: string, reactions: Reaction[]) => void;
  onState: (state: StreamState) => void;
  /** 云函数按时收尾（最长运行时间到了），带着最新序号马上重连就行。 */
  onBye: () => void;
  onError: () => void;
};

function parseData(event: Event): Record<string, unknown> | null {
  try {
    const data = JSON.parse((event as MessageEvent<string>).data);
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** 用 SSE 收这个群 after 之后的消息。返回关闭函数。浏览器自带的自动重连不用，由调用方带新序号重开。 */
export function openEventStream(
  groupCode: string,
  after: number,
  targetLang: Lang,
  memberId: string,
  handlers: StreamHandlers,
): () => void {
  const query = new URLSearchParams({ groupCode, after: String(after), targetLang, memberId });
  const source = new EventSource(`${RELAY_BASE}/events?${query.toString()}`);
  let closed = false;
  const close = () => {
    closed = true;
    source.close();
  };
  source.addEventListener("ready", () => {
    if (!closed) handlers.onReady();
  });
  source.addEventListener("messages", (event) => {
    if (closed) return;
    const data = parseData(event);
    if (!data || !Array.isArray(data.messages)) return;
    handlers.onMessages(data.messages.map(asMessage).filter((item): item is RemoteMessage => item !== null));
  });
  source.addEventListener("reactions", (event) => {
    if (closed) return;
    const data = parseData(event);
    if (!data || typeof data.messageId !== "string" || !Array.isArray(data.reactions)) return;
    handlers.onReactions(data.messageId, normalizeReactions(data.reactions));
  });
  source.addEventListener("state", (event) => {
    if (closed) return;
    const data = parseData(event);
    if (!data) return;
    handlers.onState({
      members: asMembers(data.members),
      clearEpoch: asEpoch(data.clearEpoch),
      clearedAt: asClearedAt(data.clearedAt),
    });
  });
  source.addEventListener("bye", () => {
    if (closed) return;
    close();
    handlers.onBye();
  });
  source.onerror = () => {
    if (closed) return;
    close();
    handlers.onError();
  };
  return close;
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

/** 退出群：从成员表删掉自己。旧云函数没有这个接口（404）或网络失败都不拦退出，结果只供测试看。 */
/** 点一次加上，再点同一枚取消。失败时调用方把乐观更新退回去。 */
export async function postReaction(
  groupCode: string,
  messageId: string,
  emoji: string,
  memberId: string,
): Promise<ReactionResult> {
  try {
    const response = await fetch(`${RELAY_BASE}/reactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupCode, messageId, emoji, memberId }),
    });
    if (!response.ok) return { ok: false };
    const data = (await readJson(response)) as { ok?: unknown; reactions?: unknown } | null;
    if (data?.ok !== true || !Array.isArray(data.reactions)) return { ok: false };
    return { ok: true, reactions: normalizeReactions(data.reactions) };
  } catch {
    return { ok: false };
  }
}

export async function leaveGroup(groupCode: string, memberId: string): Promise<boolean> {
  try {
    const response = await fetch(`${RELAY_BASE}/leave`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupCode, memberId }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function clearAllChats(code: string): Promise<ClearResult> {
  try {
    const response = await fetch(`${RELAY_BASE}/admin/clear`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (response.status === 404) return { ok: false, reason: "unsupported" };
    if (response.status === 403) return { ok: false, reason: "denied" };
    if (!response.ok) return { ok: false, reason: "error" };
    const data = (await readJson(response)) as { ok?: unknown; clearEpoch?: unknown } | null;
    if (data?.ok !== true || asEpoch(data.clearEpoch) == null) return { ok: false, reason: "error" };
    return { ok: true };
  } catch {
    return { ok: false, reason: "error" };
  }
}
