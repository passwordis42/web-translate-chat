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
  /** 已发出的文字消息下的反应芯片。没有这一项表示还没同步过。 */
  reactions?: Reaction[];
};

export type Reaction = { emoji: string; count: number; me: boolean };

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
  /** 缺省表示旧云函数没带反应，合并时保留本地的。空数组表示云端确实没有。 */
  reactions?: Reaction[];
};

export const APP_NAME = "kai和chiyu 的专属翻译器";

/** 网页名字跟着界面语言走。中文名也是页面还没切换语言前的默认标题。 */
export const APP_NAMES = {
  zh: APP_NAME,
  ja: "kaiとchiyuの専属翻訳器",
  en: "kai and chiyu's Exclusive Translator",
} as const;

export function shouldRequestTranslation(
  message: Pick<ChatMessage, "mine" | "delivery" | "status" | "kind" | "text">,
): boolean {
  return (
    message.kind !== "join" &&
    !message.mine &&
    message.delivery === "sent" &&
    message.status === "pending" &&
    !isEmojiOnly(message.text)
  );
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
    if (isEmojiOnly(message.text)) {
      return { ...message, targetLang: lang, status: "ok", translation: null, sameLanguage: false };
    }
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

/**
 * 聊天壳贴住「现在看得见的那一块」：顶在这块的上沿，底在这块的下沿（键盘上沿）。
 * 输入行在壳的最下面，所以跟着键盘走，不用再单独平移。
 * 看得见的高度小得不像一屏时，沿用上一帧，避免输入行被甩到顶栏下面。
 */
export const KEYBOARD_INSET_MIN = 120;
export const MIN_CHAT_SHELL = 160;

export function chatShellFrame(
  innerHeight: number,
  viewportHeight: number,
  viewportOffsetTop: number,
  previousHeight: number,
): { top: number; height: number; keyboardOpen: boolean } {
  const inner = Number.isFinite(innerHeight) ? innerHeight : 0;
  const fallback = previousHeight >= MIN_CHAT_SHELL ? Math.round(previousHeight) : Math.max(0, Math.round(inner));
  if (!Number.isFinite(viewportHeight) || viewportHeight < MIN_CHAT_SHELL) {
    return { top: 0, height: fallback, keyboardOpen: false };
  }
  const offset = Number.isFinite(viewportOffsetTop) ? Math.max(0, viewportOffsetTop) : 0;
  const visibleBottom = offset + viewportHeight;
  // 偏移大到会把整壳推出屏幕时，忽略这次偏移，壳仍从顶部排下来。
  const top = inner > 0 && visibleBottom > inner + 1 ? 0 : Math.round(offset);
  const height = Math.round(viewportHeight);
  const covered = inner - (top + height);
  return { top, height, keyboardOpen: covered > KEYBOARD_INSET_MIN };
}

/** 输入面板和反应「更多」共用的 20 枚。顺序即网格从左到右、从上到下。 */
export const COMMON_EMOJI = [
  "😀",
  "😂",
  "🥰",
  "😍",
  "😊",
  "🤔",
  "😅",
  "😢",
  "😮",
  "👍",
  "👎",
  "👏",
  "🙏",
  "❤️",
  "💕",
  "🎉",
  "✨",
  "🔥",
  "👋",
  "🌸",
] as const;

/** 快捷反应条上的 6 枚，顺序固定。 */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🎉"] as const;

const COMMON_EMOJI_SET = new Set<string>(COMMON_EMOJI);

export function isCommonEmoji(emoji: string): boolean {
  return COMMON_EMOJI_SET.has(emoji);
}

function emojiPattern(): RegExp {
  return /\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?)*/gu;
}

/** 去掉空白后只剩表情才算纯表情。常用集以外的 Unicode 表情也算，这样不送去翻译。 */
export function isEmojiOnly(text: string): boolean {
  const compact = text.replace(/\s+/g, "");
  if (!compact) return false;
  return compact.replace(emojiPattern(), "").length === 0;
}

/** 译之前把表情换成占位。纯表情返回 null，整段跳过翻译。 */
export function maskEmoji(text: string): { masked: string; tokens: string[] } | null {
  if (isEmojiOnly(text)) return null;
  const tokens: string[] = [];
  const masked = text.replace(emojiPattern(), (match) => {
    const token = `⟦${tokens.length}⟧`;
    tokens.push(match);
    return token;
  });
  return { masked, tokens };
}

/** 模型若丢掉占位，把表情补在末尾。 */
export function restoreEmoji(text: string, tokens: readonly string[]): string {
  let out = text;
  const missing: string[] = [];
  tokens.forEach((emoji, index) => {
    const token = `⟦${index}⟧`;
    if (out.includes(token)) out = out.split(token).join(emoji);
    else missing.push(emoji);
  });
  return missing.length ? `${out}${missing.join("")}` : out;
}

export function normalizeReactions(value: unknown): Reaction[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<Reaction>;
    if (typeof row.emoji !== "string" || !isCommonEmoji(row.emoji)) return [];
    if (typeof row.count !== "number" || !Number.isInteger(row.count) || row.count < 1) return [];
    return [{ emoji: row.emoji, count: row.count, me: row.me === true }];
  });
}

/** 自己再点同一枚就撤掉；没点过就加上。人数到 0 时这枚芯片消失。 */
export function applyReactionToggle(reactions: readonly Reaction[], emoji: string): Reaction[] {
  const current = reactions.find((item) => item.emoji === emoji);
  if (current?.me) {
    return reactions.flatMap((item) => {
      if (item.emoji !== emoji) return [item];
      if (item.count <= 1) return [];
      return [{ ...item, count: item.count - 1, me: false }];
    });
  }
  if (current) return reactions.map((item) => (item.emoji === emoji ? { ...item, count: item.count + 1, me: true } : item));
  return [...reactions, { emoji, count: 1, me: true }];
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

/** 假名。日语必须有假名；成功、北海道这种共用汉字不算已经是日语。不含间隔号 ・。 */
const KANA_RE = /[\u3041-\u3096\u309D\u309E\u30A1-\u30FA\u30FC-\u30FE\uFF66-\uFF9D]/;
const HAN_RE = /[\u4E00-\u9FFF]/;
const LATIN_RE = /[A-Za-z]/;
/**
 * 简体里不是日文新字体的字。句子里出现这些，就仍是中文。
 * 不能因为模型把 sourceLang 写成 ja，或在末尾夹一个假名，就当成日语。
 */
const SIMPLIFIED_ONLY_RE =
  /[这还没过对时说让从个东车门问间现发经长开关习语话请谢觉应给听见观吗么丽两爱头电书买鱼页飞饭儿产动无钱丝业样谁亿亚严为欢错厉们]/;
/** 中日都有的字拼出的中文句式。没有简体专字时也要认出来。 */
const CHINESE_PHRASES = ["的话", "的意思", "没有", "我也", "很多", "好看", "不错", "厉害", "哈哈", "什么", "怎么", "为什么", "真的", "有点", "不是"];

function stripPlaceholders(text: string): string {
  return text.replace(/⟦\d+⟧/g, "");
}

function analyzeText(text: string): { kana: boolean; han: boolean; latin: boolean; chinese: boolean } {
  const stripped = stripPlaceholders(text);
  const simplified = SIMPLIFIED_ONLY_RE.test(stripped);
  const phrase = CHINESE_PHRASES.some((item) => stripped.includes(item));
  return {
    kana: KANA_RE.test(stripped),
    han: HAN_RE.test(stripped),
    latin: LATIN_RE.test(stripped),
    chinese: simplified || phrase,
  };
}

/** 从文字本身看语言。没有假名的汉字（含成功、北海道）算中文，不算日文。 */
function scriptLanguage(text: string): Lang | null {
  const info = analyzeText(text);
  if (info.chinese) return "zh";
  if (info.kana) return "ja";
  if (info.han) return "zh";
  if (info.latin) return "en";
  return null;
}

export function textIsTargetLanguage(text: string, target: Lang): boolean {
  const info = analyzeText(text);
  if (target === "ja") return info.kana && !info.chinese;
  if (target === "zh") return info.chinese || (info.han && !info.kana);
  return info.latin && !info.han && !info.kana && !info.chinese;
}

function isScriptNeutral(text: string): boolean {
  const info = analyzeText(text);
  return !info.kana && !info.han && !info.latin && !info.chinese;
}

function reportedSourceLang(original: string, target: Lang, modelSource: string): SourceLang {
  const script = scriptLanguage(original);
  if (script) return script;
  if (isLang(modelSource) && modelSource !== target) return modelSource;
  return "unknown";
}

/**
 * 译文必须写在要求的目标语言里。
 * 模型自称 sourceLang 已是目标语言，或译文和原文相同，都不能单独放行。
 * 只有原文本身就是目标语言时才可以原样留下；日语必须真有假名。
 */
export function judgeTranslation(original: string, target: Lang, sourceLang: string, translation: string): ModelParse {
  const trimmedTranslation = translation.trim();
  const trimmedOriginal = original.trim();
  if (!trimmedTranslation) return { ok: false };

  const identical = trimmedTranslation === trimmedOriginal;
  const originalIsTarget = textIsTargetLanguage(trimmedOriginal, target);
  const translationIsTarget = textIsTargetLanguage(trimmedTranslation, target);
  const neutral = isScriptNeutral(trimmedOriginal) && isScriptNeutral(trimmedTranslation);
  if (!translationIsTarget && !(neutral && identical)) return { ok: false };

  return {
    ok: true,
    sourceLang: reportedSourceLang(trimmedOriginal, target, sourceLang),
    translation,
    sameLanguage: (originalIsTarget && identical) || (neutral && identical),
  };
}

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
  const sourceLang = isLang(record.sourceLang) ? record.sourceLang : "unknown";
  return judgeTranslation(original, target, sourceLang, record.translation);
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
  const reactions = normalizeReactions(message.reactions);
  const next: ChatMessage = { ...message, delivery, seq, authorName, kind, reactions };
  if (kind === "join") return { ...next, delivery: "sent", status: "ok", translation: null };
  if (next.delivery === "sending") {
    return { ...next, delivery: "send_failed" };
  }
  if (next.delivery === "sent" && next.status === "pending") {
    return { ...next, status: "failed", translation: null, sameLanguage: false };
  }
  return next;
}

/** 存着的成功译文还过不过现在的接受规则。过不了就要重新翻译，合格的不动。 */
export function storedTranslationAccepted(
  original: string,
  target: Lang,
  sourceLang: string,
  translation: string | null,
): boolean {
  if (typeof translation !== "string" || translation.trim() === "") return false;
  return judgeTranslation(original, target, sourceLang, translation).ok;
}

/**
 * 这台浏览器里已经收下的坏译文改回待译，好让现有的待译流程再请求 /translate。
 * 自己的消息和纯表情不动。合格的译文原样留下。
 */
function dropStaleTranslation(message: ChatMessage): ChatMessage {
  if (message.mine || message.kind === "join" || isEmojiOnly(message.text)) return message;
  if (message.status !== "ok" || !message.translation) return message;
  if (storedTranslationAccepted(message.text, message.targetLang, message.sourceLang, message.translation)) return message;
  return { ...message, status: "pending", translation: null, sameLanguage: false, sourceLang: "unknown" };
}

/** 刷新中断的发送或翻译没有结果。原文留下，方便用同一个 ID 重试。 */
export function normalizeStored(data: unknown): ChatMessage[] {
  if (!Array.isArray(data)) return [];
  return data.filter(isMessage).map((message) => dropStaleTranslation(finishStored(message)));
}

function viewedTranslation(item: RemoteMessage, viewerLang: Lang, mine: boolean): Pick<
  ChatMessage,
  "targetLang" | "status" | "translation" | "sourceLang" | "sameLanguage"
> {
  if (mine || item.kind === "join" || isEmojiOnly(item.text)) {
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
    if (!storedTranslationAccepted(item.text, viewerLang, translation.sourceLang, translation.text)) {
      return {
        targetLang: viewerLang,
        status: "pending",
        translation: null,
        sourceLang: "unknown",
        sameLanguage: false,
      };
    }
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
    // 刚发出的消息会被推送再送一次，那时反应往往还是空的。空数组不能把本地已经点上的反应冲掉。
    // 真的取消走单独的 reactions 事件，那里直接写最终数组。
    const incomingReactions = Array.isArray(item.reactions) ? normalizeReactions(item.reactions) : null;
    const reactions =
      incomingReactions == null
        ? (current?.reactions ?? [])
        : current && incomingReactions.length === 0 && (current.reactions?.length ?? 0) > 0
          ? (current.reactions ?? [])
          : incomingReactions;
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
        reactions,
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
      reactions,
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
