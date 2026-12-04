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

module.exports = {
  GROUP_CODES,
  LANGS,
  ADMIN_CODE,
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
};
