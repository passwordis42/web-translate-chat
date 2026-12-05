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

function stripPlaceholders(text) {
  return String(text ?? "").replace(/⟦\d+⟧/g, "");
}

function analyzeText(text) {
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
function scriptLanguage(text) {
  const info = analyzeText(text);
  if (info.chinese) return "zh";
  if (info.kana) return "ja";
  if (info.han) return "zh";
  if (info.latin) return "en";
  return null;
}

function textIsTargetLanguage(text, target) {
  const info = analyzeText(text);
  if (target === "ja") return info.kana && !info.chinese;
  if (target === "zh") return info.chinese || (info.han && !info.kana);
  if (target === "en") return info.latin && !info.han && !info.kana && !info.chinese;
  return false;
}

function isScriptNeutral(text) {
  const info = analyzeText(text);
  return !info.kana && !info.han && !info.latin && !info.chinese;
}

function reportedSourceLang(original, target, modelSource) {
  const script = scriptLanguage(original);
  if (script) return script;
  if (LANGS.has(modelSource) && modelSource !== target) return modelSource;
  return "unknown";
}

/**
 * 译文必须写在要求的目标语言里。
 * 模型自称 sourceLang 已是目标语言，或译文和原文相同，都不能单独放行。
 * 只有原文本身就是目标语言时才可以原样留下；日语必须真有假名。
 */
function judgeTranslation(original, target, sourceLang, translation) {
  const translationText = String(translation ?? "");
  const originalText = String(original ?? "");
  const trimmedTranslation = translationText.trim();
  const trimmedOriginal = originalText.trim();
  if (!trimmedTranslation) return { ok: false };

  const identical = trimmedTranslation === trimmedOriginal;
  const originalIsTarget = textIsTargetLanguage(trimmedOriginal, target);
  const translationIsTarget = textIsTargetLanguage(trimmedTranslation, target);
  const neutral = isScriptNeutral(trimmedOriginal) && isScriptNeutral(trimmedTranslation);
  if (!translationIsTarget && !(neutral && identical)) return { ok: false };

  const modelSource = LANGS.has(sourceLang) ? sourceLang : "unknown";
  return {
    ok: true,
    sourceLang: reportedSourceLang(trimmedOriginal, target, modelSource),
    translation: translationText,
    sameLanguage: (originalIsTarget && identical) || (neutral && identical),
  };
}

/**
 * 已经存下来的译文再过一遍接受规则。
 * 现在过不了的不往外给（调用方当成还没有译文，网页会重新请求 /translate）。
 * 仍然合格的原样返回，不因为函数更新了就重译。失败记录保持失败，避免反复自动重试。
 * 这里只判断，不写数据库。
 */
function serveStoredTranslation(original, stored) {
  if (!stored) return null;
  if (stored.status !== "ok") return stored;
  const target = stored.target_lang;
  const text = stored.translation;
  if (!validateLang(target) || typeof text !== "string" || text.trim() === "") return null;
  const judged = judgeTranslation(original, target, stored.source_lang || "unknown", text);
  if (!judged.ok) return null;
  return stored;
}

function buildTranslationPrompt(targetLang) {
  const targetName = targetLang === "zh" ? "Chinese" : targetLang === "ja" ? "Japanese" : "English";
  return [
    "You translate one chat message into the requested target language.",
    `Target language: ${targetName}.`,
    "The translation must be written in the target language.",
    "When the target is Japanese, write Japanese. Do not return Chinese.",
    "When the target is Chinese, write Chinese. Do not return Japanese.",
    "When the target is English, write English. Do not return Chinese or Japanese.",
    'Detect sourceLang as exactly one of "zh", "ja", "en" from the message script and grammar.',
    "Han characters shared by Chinese and Japanese, including 成功, are not proof that the message is Japanese.",
    "A Chinese sentence that mentions a Japanese place or shrine (北海道, 神社, 京都) is still Chinese. Translate the whole sentence.",
    "Japanese needs kana. Han text without kana is not already Japanese.",
    "Copy the original into translation only when the entire message is already in the target language.",
    "Do not copy the source when the source is not in the target language.",
    "Do not use a copy rule to leave Chinese unchanged for a Japanese target, or Japanese unchanged for a Chinese target.",
    "Keep tokens like ⟦0⟧ unchanged and in the same place. Do not translate or drop them.",
    'Return only JSON: {"sourceLang":"zh","translation":"..."}',
    "No markdown and no extra words.",
  ].join(" ");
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
  return judgeTranslation(original, target, sourceLang, data.translation);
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
  textIsTargetLanguage,
  judgeTranslation,
  serveStoredTranslation,
  buildTranslationPrompt,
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
