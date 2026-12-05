/** 五个群的码。可以出现在公开页面里。对应关系仍是暂定顺序，不是医生指定的。 */
const GROUP_CODES = new Set(["11", "22", "33", "44", "55"]);
const LANGS = new Set(["zh", "ja", "en"]);
/** 管理员清空用的码。和群码一样写在公开页面里，只防手滑，不当密码用。 */
const ADMIN_CODE = "888";
const RETENTION_MS = 24 * 60 * 60 * 1000;

function validateGroupCode(code) {
  return typeof code === "string" && GROUP_CODES.has(code);
}

function validateAdminCode(code) {
  return code === ADMIN_CODE;
}

function validateLang(lang) {
  return typeof lang === "string" && LANGS.has(lang);
}

function normalizeId(id) {
  if (typeof id !== "string") return null;
  const trimmed = id.trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(trimmed)) return null;
  return trimmed;
}

function normalizeName(name) {
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 40) return null;
  return trimmed;
}

function normalizeText(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 4000) return null;
  return trimmed;
}

/**
 * 同一个消息 ID 再送一次：正文和群码都相同则当成同一次发送。
 * 正文或群码不同则拒绝，避免一条 ID 被改成另一条消息。
 */
function decideSend(existing, incoming) {
  if (!existing) return "insert";
  if (existing.group_code === incoming.groupCode && existing.body === incoming.text) return "duplicate";
  return "conflict";
}

/**
 * 同一台设备再次进群：第一次进来或换了名字才发进群提示。
 * 刷新页面、回到列表再进来，名字没变就不再提示。
 */
function decideJoin(existing, name) {
  if (!existing) return "new";
  if (existing.name !== name) return "renamed";
  return "same";
}

/** 清空后还在群里的人重新报到（rejoin）只恢复成员，不再发进群提示。 */
function announcesJoin(decision, rejoin) {
  return decision !== "same" && rejoin !== true;
}

/** 清空次数：chat_clears 里最大的 id。一次都没清过是 0。 */
function clearEpochOf(rows) {
  return rows && rows[0] ? Number(rows[0].id) : 0;
}

/** 最近一次清空的时间（ISO 字符串）。一次都没清过是 null。 */
function clearedAtOf(rows) {
  if (!rows || !rows[0] || !rows[0].cleared_at) return null;
  const time = new Date(rows[0].cleared_at);
  return Number.isNaN(time.getTime()) ? null : time.toISOString();
}

function retentionCutoff(nowMs) {
  return new Date(nowMs - RETENTION_MS).toISOString();
}

function parseModelContent(raw, target, original) {
  const trimmed = String(raw || "")
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false };
  let data;
  try {
    data = JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    return { ok: false };
  }
  if (!data || typeof data.translation !== "string" || data.translation.trim() === "") return { ok: false };
  const sourceLang = LANGS.has(data.sourceLang) ? data.sourceLang : "unknown";
  const translation = data.translation;
  const sameLanguage = sourceLang === target || translation.trim() === original.trim();
  return { ok: true, sourceLang, translation, sameLanguage };
}

function routePath(pathname) {
  const path = pathname.split("?")[0];
  const marker = "/web-translate-chat";
  const index = path.indexOf(marker);
  const rest = index >= 0 ? path.slice(index + marker.length) : path;
  if (rest === "" || rest === "/") return "/";
  return rest.startsWith("/") ? rest.replace(/\/+$/, "") || "/" : `/${rest.replace(/\/+$/, "")}`;
}

/** 输入面板和反应「更多」共用的 20 枚。顺序即网格从左到右、从上到下。 */
const COMMON_EMOJI = [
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
];
const COMMON_EMOJI_SET = new Set(COMMON_EMOJI);
/** 快捷反应条上的 6 枚，顺序固定。 */
const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🎉"];

function isCommonEmoji(emoji) {
  return typeof emoji === "string" && COMMON_EMOJI_SET.has(emoji);
}

function emojiPattern() {
  return /\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?)*/gu;
}

/** 去掉空白后只剩表情（含常用集以外的 Unicode 表情）才算纯表情。 */
function isEmojiOnly(text) {
  if (typeof text !== "string") return false;
  const compact = text.replace(/\s+/g, "");
  if (!compact) return false;
  return compact.replace(emojiPattern(), "").length === 0;
}

/**
 * 译之前把表情换成 ⟦0⟧ 这样的占位，模型看不到表情码点。
 * 纯表情返回 null，调用方整段跳过翻译。
 */
function maskEmoji(text) {
  if (isEmojiOnly(text)) return null;
  const tokens = [];
  const masked = text.replace(emojiPattern(), (match) => {
    const token = `⟦${tokens.length}⟧`;
    tokens.push(match);
    return token;
  });
  return { masked, tokens };
}

/** 模型若丢掉占位，把表情补在末尾，不让码点消失。 */
function restoreEmoji(text, tokens) {
  let out = String(text ?? "");
  const missing = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = `⟦${index}⟧`;
    if (out.includes(token)) out = out.split(token).join(tokens[index]);
    else missing.push(tokens[index]);
  }
  return missing.length ? `${out}${missing.join("")}` : out;
}

/**
 * 反应行按 created_at 归并成 { emoji, count, me }。
 * 同一枚表情的顺序按第一次出现，me 表示这个 memberId 点过。
 * 返回按 messageId 排序，方便推送流做稳定的前后对比。
 */
function summarizeReactions(rows, memberId) {
  const sorted = [...(rows || [])].sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
  const byMessage = new Map();
  for (const row of sorted) {
    if (!row || !isCommonEmoji(row.emoji) || typeof row.message_id !== "string") continue;
    let perEmoji = byMessage.get(row.message_id);
    if (!perEmoji) {
      perEmoji = new Map();
      byMessage.set(row.message_id, perEmoji);
    }
    let bucket = perEmoji.get(row.emoji);
    if (!bucket) {
      bucket = { emoji: row.emoji, count: 0, me: false };
      perEmoji.set(row.emoji, bucket);
    }
    bucket.count += 1;
    if (memberId && row.member_id === memberId) bucket.me = true;
  }
  return [...byMessage.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([messageId, perEmoji]) => ({ messageId, reactions: [...perEmoji.values()] }));
}

/** 表还没建时收发不能 500。只认「关系不存在」这一类错误。 */
function missingRelation(error, table) {
  const text = JSON.stringify(error) || "";
  if (/"42P01"/.test(text) || /"PGRST205"/.test(text)) return true;
  return text.includes(table) && /does not exist|schema cache|Could not find|undefined_table/i.test(text);
}

function isUniqueViolation(error) {
  const text = JSON.stringify(error) || "";
  return /"23505"/.test(text) || /duplicate key|already exists/i.test(text);
}

module.exports = {
  GROUP_CODES,
  LANGS,
  ADMIN_CODE,
  COMMON_EMOJI,
  QUICK_REACTIONS,
  validateGroupCode,
  validateAdminCode,
  validateLang,
  normalizeId,
  normalizeName,
  normalizeText,
  decideSend,
  decideJoin,
  announcesJoin,
  clearEpochOf,
  clearedAtOf,
  retentionCutoff,
  parseModelContent,
  routePath,
  isCommonEmoji,
  isEmojiOnly,
  maskEmoji,
  restoreEmoji,
  summarizeReactions,
  missingRelation,
  isUniqueViolation,
};
