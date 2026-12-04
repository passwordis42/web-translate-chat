/**
 * 群组码与群名的对应是原型里的暂定顺序，不是医生指定的：
 * 群组一 11，群组二 22，群组三 33，群组四 44，群组五 55。
 */
export const GROUPS = [
  { id: "g1", code: "11" },
  { id: "g2", code: "22" },
  { id: "g3", code: "33" },
  { id: "g4", code: "44" },
  { id: "g5", code: "55" },
] as const;

export type GroupId = (typeof GROUPS)[number]["id"];

export const LANGS = ["zh", "ja", "en"] as const;
export type Lang = (typeof LANGS)[number];
export type SourceLang = Lang | "unknown";

export type Delivery = "sending" | "sent" | "send_failed";

export type ChatMessage = {
  id: string;
  mine: boolean;
  text: string;
  sourceLang: SourceLang;
  translation: string | null;
  targetLang: Lang;
  status: "pending" | "ok" | "failed";
  sameLanguage: boolean;
  createdAt: number;
  /** 云端序号。还没确认写入时为空。 */
  seq: number | null;
  /** 已发送只在数据库确认写入之后。 */
  delivery: Delivery;
  /** 发送者自己填的显示名称。旧消息没有。 */
  authorName: string | null;
  /** join 是进群提示：正文是进入者的名称，不翻译，不算对话。 */
  kind: MessageKind;
};

export type MessageKind = "text" | "join";

export type Member = { name: string; joinedAt: string; you: boolean };

export type RemoteTranslation = {
  status: "ok" | "failed";
  text: string | null;
  sourceLang: SourceLang;
  sameLanguage: boolean;
  targetLang: Lang;
};

export type RemoteMessage = {
  id: string;
  seq: number;
  text: string;
  createdAt: string;
  translation: RemoteTranslation | null;
  authorName?: string | null;
  kind?: MessageKind;
};

export const APP_NAME = "kai和chiyu 的专属翻译器";

/** 网页名字跟着界面语言走。中文名也是页面还没切换语言前的默认标题。 */
export const APP_NAMES = {
  zh: APP_NAME,
  ja: "kaiとchiyuの専属翻訳器",
  en: "kai and chiyu's Exclusive Translator",
} as const;

export function shouldRequestTranslation(
  message: Pick<ChatMessage, "mine" | "delivery" | "status" | "kind">,
): boolean {
  return message.kind !== "join" && !message.mine && message.delivery === "sent" && message.status === "pending";
}

/**
 * 进群提示也算聊天里已有的内容。新设备只从进群那一刻往后收，看不到之前的进群提示，
 * 所以成员条里已经有人时也不显示空状态。members 为 null 表示云函数还没返回成员。
 */
export function showsEmptyState(messages: readonly unknown[], members: readonly unknown[] | null): boolean {
  return messages.length === 0 && (members === null || members.length === 0);
}

export function speakerName(
  message: Pick<ChatMessage, "mine" | "authorName">,
  me: string,
  other: string,
): string {
  const name = message.authorName?.trim();
  if (name) return name;
  return message.mine ? me : other;
}

export function messagesForViewerLanguage(messages: ChatMessage[], lang: Lang): ChatMessage[] {
  return messages.map((message) => {
    if (message.kind === "join") return message;
    if (message.mine) {
      if (!message.translation && message.status !== "pending") return message;
      return { ...message, translation: null, status: "ok", sameLanguage: false };
    }
    if (message.targetLang === lang) return message;
    return {
      ...message,
      targetLang: lang,
      status: "pending",
      translation: null,
      sameLanguage: false,
    };
  });
}

export function groupById(id: string) {
  return GROUPS.find((group) => group.id === id) ?? null;
}

export function groupByCode(code: string) {
  return GROUPS.find((group) => group.code === code) ?? null;
}

export function codeMatches(groupId: string, digits: string): "short" | "wrong" | "ok" {
  const group = groupById(groupId);
  if (!group) return "wrong";
  if (!/^\d{2}$/.test(digits)) return "short";
  if (digits !== group.code) return "wrong";
  return "ok";
}

/** 管理员清空用的码。和群码一样写在页面里，只防手滑。 */
export const ADMIN_CODE = "888";

/** 两位已经输满，但它不是群码、又是管理码的开头（88）：再给一格，不当作错码拦下。 */
export function wantsThirdDigit(twoDigits: string): boolean {
  return (
    /^\d{2}$/.test(twoDigits) &&
    ADMIN_CODE.startsWith(twoDigits) &&
    !GROUPS.some((group) => group.code === twoDigits)
  );
}

export function readCodeEntry(groupId: string, typed: string): "short" | "wrong" | "ok" | "admin" {
  if (typed === ADMIN_CODE) return "admin";
  if (typed.length > 2) return "wrong";
  return codeMatches(groupId, typed);
}

/**
 * 云函数返回的清空次数和这台浏览器记下的不同，说明管理员清空过。
 * 没记过的按 0 算：清空功能上线前就进群的浏览器，第一次看到清空次数大于 0 也要重置。
 * 旧版云函数不带清空次数（null），什么都不做。
 */
export function clearedSince(known: number | null, remote: number | null): boolean {
  return remote != null && remote !== (known ?? 0);
}

/**
 * 这台浏览器没记过清空次数（清空功能上线前就打开过），却发现云端清空过：
 * 只留下清空时间之后的本地记录。拿不到清空时间就全部清掉。
 */
export function keepAfterClear(messages: readonly ChatMessage[], clearedAt: string | null): ChatMessage[] {
  const cutoff = clearedAt ? Date.parse(clearedAt) : Number.NaN;
  if (Number.isNaN(cutoff)) return [];
  return messages.filter((message) => message.createdAt >= cutoff);
}

/** 每次打开页面都要出现界面语言弹窗，包括已记住群组码、已选过界面语言。 */
export function shouldShowUiLanguageModal(): boolean {
  return true;
}

export function isBlank(text: string): boolean {
  return text.trim().length === 0;
}

export function isLang(value: unknown): value is Lang {
  return value === "zh" || value === "ja" || value === "en";
}

export const GROUP_COOKIE = "wtc_group";

export function readCodeFromCookie(cookie: string): string | null {
  const parts = cookie.split(";").map((part) => part.trim());
  for (const part of parts) {
    const prefix = `${GROUP_COOKIE}=`;
    if (!part.startsWith(prefix)) continue;
    try {
      const value = decodeURIComponent(part.slice(prefix.length));
      return groupByCode(value) ? value : null;
    } catch {
      return null;
    }
  }
  return null;
}

export type ModelParse =
  | {
      ok: true;
      sourceLang: SourceLang;
      translation: string;
      sameLanguage: boolean;
    }
  | { ok: false };

export function parseModelContent(raw: string, target: Lang, original: string): ModelParse {
  const trimmed = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false };
  let data: unknown;
  try {
    data = JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    return { ok: false };
  }
  if (!data || typeof data !== "object") return { ok: false };
  const record = data as { sourceLang?: unknown; translation?: unknown };
  if (typeof record.translation !== "string" || record.translation.trim() === "") {
    return { ok: false };
  }
  const sourceLang: SourceLang = isLang(record.sourceLang) ? record.sourceLang : "unknown";
  const translation = record.translation;
  const sameLanguage = sourceLang === target || translation.trim() === original.trim();
  return { ok: true, sourceLang, translation, sameLanguage };
}

export function applyTranslation(message: ChatMessage, result: ModelParse): ChatMessage {
  if (!result.ok) {
    return {
      ...message,
      status: "failed",
      translation: null,
      sameLanguage: false,
      text: message.text,
    };
  }
  return {
    ...message,
    status: "ok",
    sourceLang: result.sourceLang,
    translation: result.translation,
    sameLanguage: result.sameLanguage,
    text: message.text,
  };
}

function isMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ChatMessage>;
  return (
    typeof item.id === "string" &&
    typeof item.mine === "boolean" &&
    typeof item.text === "string" &&
    (item.sourceLang === "unknown" || isLang(item.sourceLang)) &&
    (item.translation === null || typeof item.translation === "string") &&
    isLang(item.targetLang) &&
    (item.status === "pending" || item.status === "ok" || item.status === "failed") &&
    typeof item.sameLanguage === "boolean" &&
    typeof item.createdAt === "number"
  );
}

function finishStored(message: ChatMessage): ChatMessage {
  const delivery: Delivery =
    message.delivery === "sending" || message.delivery === "send_failed" || message.delivery === "sent"
      ? message.delivery
      : "sent";
  const seq = typeof message.seq === "number" ? message.seq : null;
  const authorName = typeof message.authorName === "string" && message.authorName.trim() ? message.authorName.trim() : null;
  const kind: MessageKind = message.kind === "join" ? "join" : "text";
  const next: ChatMessage = { ...message, delivery, seq, authorName, kind };
  if (kind === "join") return { ...next, delivery: "sent", status: "ok", translation: null };
  if (next.delivery === "sending") {
    return { ...next, delivery: "send_failed" };
  }
  if (next.delivery === "sent" && next.status === "pending") {
    return { ...next, status: "failed", translation: null, sameLanguage: false };
  }
  return next;
}

/** 刷新中断的发送或翻译没有结果。原文留下，方便用同一个 ID 重试。 */
export function normalizeStored(data: unknown): ChatMessage[] {
  if (!Array.isArray(data)) return [];
  return data.filter(isMessage).map((message) => finishStored(message));
}

function viewedTranslation(item: RemoteMessage, viewerLang: Lang, mine: boolean): Pick<
  ChatMessage,
  "targetLang" | "status" | "translation" | "sourceLang" | "sameLanguage"
> {
  if (mine || item.kind === "join") {
    return {
      targetLang: viewerLang,
      status: "ok",
      translation: null,
      sourceLang: "unknown",
      sameLanguage: false,
    };
  }
  const translation = item.translation;
  if (translation && translation.targetLang === viewerLang && translation.status === "ok" && translation.text) {
    return {
      targetLang: viewerLang,
      status: "ok",
      translation: translation.text,
      sourceLang: translation.sourceLang,
      sameLanguage: translation.sameLanguage,
    };
  }
  if (translation && translation.targetLang === viewerLang && translation.status === "failed") {
    return {
      targetLang: viewerLang,
      status: "failed",
      translation: null,
      sourceLang: translation.sourceLang,
      sameLanguage: false,
    };
  }
  return {
    targetLang: viewerLang,
    status: "pending",
    translation: null,
    sourceLang: "unknown",
    sameLanguage: false,
  };
}

export function mergeRelayMessages(
  local: ChatMessage[],
  remote: RemoteMessage[],
  ownIds: ReadonlySet<string>,
  viewerLang: Lang,
): { messages: ChatMessage[]; cursor: number | null } {
  const byId = new Map(local.map((message) => [message.id, message]));
  for (const item of remote) {
    const createdAt = Date.parse(item.createdAt);
    const current = byId.get(item.id);
    const mine = ownIds.has(item.id) || Boolean(current?.mine);
    const viewed = viewedTranslation(item, viewerLang, mine);
    const authorName = item.authorName?.trim() || current?.authorName || null;
    const kind: MessageKind = item.kind === "join" ? "join" : "text";
    if (!current) {
      byId.set(item.id, {
        id: item.id,
        mine,
        text: item.text,
        createdAt: Number.isNaN(createdAt) ? Date.now() : createdAt,
        seq: item.seq,
        delivery: "sent",
        authorName,
        kind,
        ...viewed,
      });
      continue;
    }
    byId.set(item.id, {
      ...current,
      mine: current.mine || mine,
      text: item.text,
      seq: item.seq,
      delivery: "sent",
      createdAt: Number.isNaN(createdAt) ? current.createdAt : createdAt,
      authorName,
      kind,
      ...viewed,
    });
  }
  const messages = [...byId.values()].sort((a, b) => {
    if (a.seq != null && b.seq != null && a.seq !== b.seq) return a.seq - b.seq;
    if (a.seq != null && b.seq == null) return -1;
    if (a.seq == null && b.seq != null) return 1;
    return a.createdAt - b.createdAt;
  });
  // 只看这一页远程消息。本地自己发出去的更大 seq 不能把接收位置往前推。
  const cursor =
    remote.length === 0 ? null : remote.reduce((max, item) => Math.max(max, item.seq), remote[0].seq);
  return { messages, cursor };
}
