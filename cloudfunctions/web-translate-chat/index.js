const http = require("http");
const { URL } = require("url");
const cloudbase = require("@cloudbase/node-sdk");
const {
  GROUP_CODES,
  announcesJoin,
  clearEpochOf,
  clearedAtOf,
  decideJoin,
  decideSend,
  normalizeId,
  normalizeName,
  normalizeText,
  isCommonEmoji,
  isEmojiOnly,
  isUniqueViolation,
  maskEmoji,
  missingRelation,
  buildTranslationPrompt,
  judgeTranslation,
  serveStoredTranslation,
  parseModelContent,
  restoreEmoji,
  retentionCutoff,
  routePath,
  summarizeReactions,
  validateAdminCode,
  validateGroupCode,
  validateLang,
} = require("./logic");
const { notifyGroup, runEventStream } = require("./events");

const QWEN_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
const QWEN_MODEL = "qwen3.8-flash";
const ENV_ID = "yishengstudio-001-d7d9opfc0d2452";
const MESSAGE_COLUMNS = "seq,id,group_code,body,sender_name,kind,created_at";
const SEEN_REFRESH_MS = 60 * 1000;

let app;

function database() {
  if (!app) {
    const env = process.env.TCB_ENV || ENV_ID;
    const accessKey = process.env.CLOUDBASE_APIKEY;
    app = accessKey ? cloudbase.init({ env, accessKey }) : cloudbase.init({ env });
  }
  return app.rdb();
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "https://passwordis42.github.io",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Vary": "Origin",
};

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new Error("body_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(null);
      }
    });
    req.on("error", reject);
  });
}

function toMessage(row, translation, reactions) {
  // 旧的 chat_translations 行也要过接受规则。不合格就不当作已有译文，网页会再请求翻译。
  const served = serveStoredTranslation(row.body, translation);
  return {
    id: row.id,
    seq: Number(row.seq),
    text: row.body,
    createdAt: row.created_at,
    authorName: row.sender_name || null,
    kind: row.kind === "join" ? "join" : "text",
    reactions: Array.isArray(reactions) ? reactions : [],
    translation: served
      ? {
          status: served.status,
          text: served.translation,
          sourceLang: served.source_lang || "unknown",
          sameLanguage: Boolean(served.same_language),
          targetLang: served.target_lang,
        }
      : null,
  };
}

async function purgeExpired(db) {
  const cutoff = retentionCutoff(Date.now());
  const { data: oldRows, error: listError } = await db
    .from("chat_messages")
    .select("id")
    .lt("created_at", cutoff)
    .limit(200);
  if (listError) throw listError;
  const ids = (oldRows || []).map((row) => row.id);
  if (ids.length === 0) return;
  const { error: translationError } = await db.from("chat_translations").delete().in("message_id", ids);
  if (translationError) throw translationError;
  await deleteReactions(db, (query) => query.in("message_id", ids));
  const { error: messageError } = await db.from("chat_messages").delete().in("id", ids);
  if (messageError) throw messageError;
}

/** 反应表还没建时当作没有反应，收发和推送照常。别的数据库错误仍抛出去。 */
async function loadReactionRows(db, groupCode) {
  try {
    const { data, error } = await db
      .from("chat_reactions")
      .select("message_id,emoji,member_id,created_at")
      .eq("group_code", groupCode)
      .order("created_at", { ascending: true })
      .limit(5000);
    if (error) throw error;
    return data || [];
  } catch (error) {
    if (missingRelation(error, "chat_reactions")) return null;
    throw error;
  }
}

async function deleteReactions(db, apply) {
  try {
    const { error } = await apply(db.from("chat_reactions").delete());
    if (error) throw error;
  } catch (error) {
    if (!missingRelation(error, "chat_reactions")) throw error;
  }
}

function reactionsOn(summary, messageId) {
  if (!summary) return [];
  const found = summary.find((item) => item.messageId === messageId);
  return found ? found.reactions : [];
}

async function purgeMembers(db) {
  const { error } = await db.from("chat_members").delete().lt("seen_at", retentionCutoff(Date.now()));
  if (error) throw error;
}

async function loadMembers(db, groupCode, memberId) {
  const { data, error } = await db
    .from("chat_members")
    .select("member_id,name,joined_at")
    .eq("group_code", groupCode)
    .order("joined_at", { ascending: true })
    .limit(50);
  if (error) throw error;
  return (data || []).map((row) => ({
    name: row.name,
    joinedAt: row.joined_at,
    you: Boolean(memberId) && row.member_id === memberId,
  }));
}

async function touchMember(db, groupCode, memberId) {
  const stale = new Date(Date.now() - SEEN_REFRESH_MS).toISOString();
  const { error } = await db
    .from("chat_members")
    .update({ seen_at: new Date().toISOString() })
    .eq("group_code", groupCode)
    .eq("member_id", memberId)
    .lt("seen_at", stale);
  if (error) throw error;
}

async function currentSeq(db, groupCode) {
  const { data, error } = await db
    .from("chat_messages")
    .select("seq")
    .eq("group_code", groupCode)
    .order("seq", { ascending: false })
    .limit(1);
  if (error) throw error;
  return data && data[0] ? Number(data[0].seq) : 0;
}

async function readClearState(db) {
  const { data, error } = await db
    .from("chat_clears")
    .select("id,cleared_at")
    .order("id", { ascending: false })
    .limit(1);
  if (error) throw error;
  return { clearEpoch: clearEpochOf(data), clearedAt: clearedAtOf(data) };
}

/** 还没执行清空迁移时，收发照常，只是不带清空次数和清空时间。 */
async function clearStateOrNull(db) {
  try {
    return await readClearState(db);
  } catch {
    return null;
  }
}

function withClearState(data, clearState) {
  return clearState == null ? data : { ...data, clearEpoch: clearState.clearEpoch, clearedAt: clearState.clearedAt };
}

async function loadTranslations(db, ids, targetLang) {
  if (!ids.length || !validateLang(targetLang)) return new Map();
  const { data, error } = await db
    .from("chat_translations")
    .select("message_id,target_lang,status,translation,source_lang,same_language")
    .in("message_id", ids)
    .eq("target_lang", targetLang);
  if (error) throw error;
  return new Map((data || []).map((row) => [row.message_id, row]));
}

async function handleCursor(res, groupCode) {
  if (!validateGroupCode(groupCode)) {
    sendJson(res, 400, { ok: false, error: "bad_group" });
    return;
  }
  const db = database();
  await purgeExpired(db);
  const seq = await currentSeq(db, groupCode);
  sendJson(res, 200, withClearState({ ok: true, seq }, await clearStateOrNull(db)));
}

async function handlePoll(res, url) {
  const groupCode = url.searchParams.get("groupCode");
  const targetLang = url.searchParams.get("targetLang") || "";
  const after = Number(url.searchParams.get("after"));
  if (!validateGroupCode(groupCode) || !Number.isInteger(after) || after < 0) {
    sendJson(res, 400, { ok: false, error: "bad_query" });
    return;
  }
  const memberId = normalizeId(url.searchParams.get("memberId"));
  const db = database();
  await purgeExpired(db);
  await purgeMembers(db);
  if (memberId) await touchMember(db, groupCode, memberId);
  const { data, error } = await db
    .from("chat_messages")
    .select(MESSAGE_COLUMNS)
    .eq("group_code", groupCode)
    .gt("seq", after)
    .order("seq", { ascending: true })
    .limit(50);
  if (error) throw error;
  const rows = data || [];
  const translations = await loadTranslations(
    db,
    rows.filter((row) => row.kind !== "join").map((row) => row.id),
    targetLang,
  );
  const reactionRows = await loadReactionRows(db, groupCode);
  const summary = reactionRows == null ? null : summarizeReactions(reactionRows, memberId);
  const members = await loadMembers(db, groupCode, memberId);
  const clearState = await clearStateOrNull(db);
  sendJson(
    res,
    200,
    withClearState(
      {
        ok: true,
        messages: rows.map((row) => toMessage(row, translations.get(row.id) || null, reactionsOn(summary, row.id))),
        members,
      },
      clearState,
    ),
  );
}

/** 推送流：先补发 after 之后的消息，再盯着这个群的新行，有就推。只读，不带 memberId 时不写任何东西。 */
async function handleEvents(req, res, url) {
  const groupCode = url.searchParams.get("groupCode");
  const targetLang = url.searchParams.get("targetLang") || "";
  const after = Number(url.searchParams.get("after"));
  if (!validateGroupCode(groupCode) || !Number.isInteger(after) || after < 0) {
    sendJson(res, 400, { ok: false, error: "bad_query" });
    return;
  }
  const memberId = normalizeId(url.searchParams.get("memberId"));
  const db = database();
  if (memberId) await touchMember(db, groupCode, memberId);
  let reactionCache = null;
  let reactionCacheAt = 0;
  async function cachedReactionRows() {
    const now = Date.now();
    if (reactionCacheAt && now - reactionCacheAt < 200) return reactionCache;
    reactionCacheAt = now;
    reactionCache = await loadReactionRows(db, groupCode);
    return reactionCache;
  }
  let closed = false;
  req.on("close", () => {
    closed = true;
  });
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
    ...CORS_HEADERS,
  });
  if (typeof res.flushHeaders === "function") res.flushHeaders();
  try {
    await runEventStream({
      groupCode,
      after,
      write: (chunk) => res.write(chunk),
      isClosed: () => closed || res.writableEnded,
      readRows: async (cursor) => {
        const { data, error } = await db
          .from("chat_messages")
          .select(MESSAGE_COLUMNS)
          .eq("group_code", groupCode)
          .gt("seq", cursor)
          .order("seq", { ascending: true })
          .limit(50);
        if (error) throw error;
        const rows = data || [];
        const translations = await loadTranslations(
          db,
          rows.filter((row) => row.kind !== "join").map((row) => row.id),
          targetLang,
        );
        const reactionRows = await cachedReactionRows();
        const summary = reactionRows == null ? null : summarizeReactions(reactionRows, memberId);
        return rows.map((row) => toMessage(row, translations.get(row.id) || null, reactionsOn(summary, row.id)));
      },
      readReactions: async (full) => {
        const reactionRows = await cachedReactionRows();
        if (reactionRows == null) return null;
        const summary = summarizeReactions(reactionRows, memberId);
        if (!full) return summary;
        const { data, error } = await db
          .from("chat_messages")
          .select("id,kind")
          .eq("group_code", groupCode)
          .order("seq", { ascending: false })
          .limit(60);
        if (error) throw error;
        const byId = new Map(summary.map((item) => [item.messageId, item.reactions]));
        const list = [];
        const seen = new Set();
        for (const row of data || []) {
          if (row.kind === "join") continue;
          seen.add(row.id);
          list.push({ messageId: row.id, reactions: byId.get(row.id) || [] });
        }
        for (const item of summary) {
          if (!seen.has(item.messageId)) list.push(item);
        }
        return list;
      },
      readState: async () => {
        const members = await loadMembers(db, groupCode, memberId);
        return withClearState({ members }, await clearStateOrNull(db));
      },
    });
  } catch {
    // 网页收到断开后会补拉并重连。
  }
  if (!res.writableEnded) res.end();
}

async function handleJoin(res, body) {
  const groupCode = body.groupCode;
  const memberId = normalizeId(body.memberId);
  const noticeId = normalizeId(body.id);
  const name = normalizeName(body.name);
  if (!validateGroupCode(groupCode) || !memberId || !noticeId || !name) {
    sendJson(res, 400, { ok: false, error: "bad_join" });
    return;
  }
  const db = database();
  await purgeMembers(db);
  const { data: memberRows, error: memberError } = await db
    .from("chat_members")
    .select("member_id,name")
    .eq("group_code", groupCode)
    .eq("member_id", memberId)
    .limit(1);
  if (memberError) throw memberError;
  const decision = decideJoin(memberRows && memberRows[0], name);
  const now = new Date().toISOString();
  if (decision === "new") {
    const { error } = await db
      .from("chat_members")
      .insert({ group_code: groupCode, member_id: memberId, name, joined_at: now, seen_at: now });
    if (error) throw error;
  } else {
    const { error } = await db
      .from("chat_members")
      .update({ name, seen_at: now })
      .eq("group_code", groupCode)
      .eq("member_id", memberId);
    if (error) throw error;
  }
  let notice = null;
  if (announcesJoin(decision, body.rejoin)) {
    const { data: existingRows, error: existingError } = await db
      .from("chat_messages")
      .select(MESSAGE_COLUMNS)
      .eq("id", noticeId)
      .limit(1);
    if (existingError) throw existingError;
    const existing = existingRows && existingRows[0];
    if (existing) {
      notice = toMessage(existing, null);
    } else {
      const { data: inserted, error: insertError } = await db
        .from("chat_messages")
        .insert({ id: noticeId, group_code: groupCode, body: name, sender_name: name, kind: "join" })
        .select(MESSAGE_COLUMNS);
      if (insertError) throw insertError;
      notice = inserted && inserted[0] ? toMessage(inserted[0], null) : null;
      notifyGroup(groupCode);
    }
  }
  const members = await loadMembers(db, groupCode, memberId);
  sendJson(res, 200, { ok: true, notice, members });
}

/**
 * 退出群：只删这名成员在 chat_members 里的一行，别人下次轮询时成员条里就没有他。
 * 不写「某某已退出」，不动聊天消息，也不删别人已经看见的反应。
 */
async function handleLeave(res, body) {
  const groupCode = body.groupCode ?? body.group_code;
  const memberId = normalizeId(body.memberId ?? body.member_id);
  if (!validateGroupCode(groupCode) || !memberId) {
    sendJson(res, 400, { ok: false, error: "bad_leave" });
    return;
  }
  const db = database();
  const { error } = await db.from("chat_members").delete().eq("group_code", groupCode).eq("member_id", memberId);
  if (error) throw error;
  sendJson(res, 200, { ok: true });
}

async function handleSend(res, body) {
  const groupCode = body.groupCode;
  const id = normalizeId(body.id);
  const text = normalizeText(body.text);
  const authorName = normalizeName(body.authorName);
  if (!validateGroupCode(groupCode) || !id || !text) {
    sendJson(res, 400, { ok: false, error: "bad_message" });
    return;
  }
  const db = database();
  await purgeExpired(db);
  const { data: existingRows, error: existingError } = await db
    .from("chat_messages")
    .select(MESSAGE_COLUMNS)
    .eq("id", id)
    .limit(1);
  if (existingError) throw existingError;
  const existing = existingRows && existingRows[0];
  const decision = existing && existing.kind === "join" ? "conflict" : decideSend(existing, { groupCode, text });
  if (decision === "conflict") {
    sendJson(res, 409, { ok: false, error: "id_conflict" });
    return;
  }
  if (decision === "duplicate") {
    sendJson(res, 200, { ok: true, duplicate: true, message: toMessage(existing, null) });
    return;
  }
  const { data: inserted, error: insertError } = await db
    .from("chat_messages")
    .insert({ id, group_code: groupCode, body: text, sender_name: authorName, kind: "text" })
    .select(MESSAGE_COLUMNS);
  if (insertError) throw insertError;
  const row = inserted && inserted[0];
  if (!row) throw new Error("insert_empty");
  notifyGroup(groupCode);
  sendJson(res, 200, { ok: true, duplicate: false, message: toMessage(row, null, []) });
}

/**
 * 给已发出的文字消息加一枚反应，或取消自己的同一枚。
 * 只接受常用 20 枚。进群提示不能反应。反应不是一条新消息。
 * 写完叫醒这个实例上的推送流，别的实例靠下一拍查库看到。
 */
async function handleReact(res, body) {
  const groupCode = body.groupCode ?? body.group_code;
  const messageId = normalizeId(body.messageId ?? body.message_id);
  const memberId = normalizeId(body.memberId ?? body.member_id);
  const emoji = body.emoji;
  if (!validateGroupCode(groupCode) || !messageId || !memberId || !isCommonEmoji(emoji)) {
    sendJson(res, 400, { ok: false, error: "bad_reaction" });
    return;
  }
  const db = database();
  const { data: rows, error } = await db
    .from("chat_messages")
    .select("id,kind,group_code")
    .eq("id", messageId)
    .limit(1);
  if (error) throw error;
  const row = rows && rows[0];
  if (!row || row.group_code !== groupCode) {
    sendJson(res, 404, { ok: false, error: "not_found" });
    return;
  }
  if (row.kind === "join") {
    sendJson(res, 400, { ok: false, error: "not_reactable" });
    return;
  }
  const { data: existingRows, error: existingError } = await db
    .from("chat_reactions")
    .select("message_id")
    .eq("message_id", messageId)
    .eq("member_id", memberId)
    .eq("emoji", emoji)
    .limit(1);
  if (existingError) throw existingError;
  if (existingRows && existingRows[0]) {
    const { error: deleteError } = await db
      .from("chat_reactions")
      .delete()
      .eq("message_id", messageId)
      .eq("member_id", memberId)
      .eq("emoji", emoji);
    if (deleteError) throw deleteError;
  } else {
    const { error: insertError } = await db.from("chat_reactions").insert({
      message_id: messageId,
      group_code: groupCode,
      emoji,
      member_id: memberId,
    });
    if (insertError) {
      if (!isUniqueViolation(insertError)) throw insertError;
      const { error: deleteError } = await db
        .from("chat_reactions")
        .delete()
        .eq("message_id", messageId)
        .eq("member_id", memberId)
        .eq("emoji", emoji);
      if (deleteError) throw deleteError;
    }
  }
  notifyGroup(groupCode);
  const reactionRows = await loadReactionRows(db, groupCode);
  const summary = reactionRows == null ? [] : summarizeReactions(reactionRows, memberId);
  sendJson(res, 200, { ok: true, reactions: reactionsOn(summary, messageId) });
}

/**
 * 一次清掉五个群的消息、进群提示、译文、反应和成员，再记一次清空。
 * 序号不重置：清空后新消息的序号接着往上走。网页看到清空次数变了，就把自己的接收位置归零重拉。
 * 先读清空次数，清空表不存在就在删数据之前报错。
 */
async function handleAdminClear(res, body) {
  if (!validateAdminCode(body.code)) {
    sendJson(res, 403, { ok: false, error: "bad_admin_code" });
    return;
  }
  const db = database();
  await readClearState(db);
  const groups = [...GROUP_CODES];
  const { error: translationError } = await db.from("chat_translations").delete().neq("message_id", "");
  if (translationError) throw translationError;
  await deleteReactions(db, (query) => query.in("group_code", groups));
  const { error: messageError } = await db.from("chat_messages").delete().in("group_code", groups);
  if (messageError) throw messageError;
  const { error: memberError } = await db.from("chat_members").delete().in("group_code", groups);
  if (memberError) throw memberError;
  const { data: inserted, error: clearError } = await db
    .from("chat_clears")
    .insert({ cleared_at: new Date().toISOString() })
    .select("id,cleared_at");
  if (clearError) throw clearError;
  sendJson(res, 200, { ok: true, clearEpoch: clearEpochOf(inserted), clearedAt: clearedAtOf(inserted) });
}

async function callQwen(text, targetLang) {
  const apiKey = process.env.QWEN_API_KEY;
  if (!apiKey) return { ok: false };
  const response = await fetch(QWEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: QWEN_MODEL,
      enable_thinking: false,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: buildTranslationPrompt(targetLang),
        },
        { role: "user", content: text },
      ],
    }),
  });
  if (!response.ok) return { ok: false };
  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") return { ok: false };
  return parseModelContent(content, targetLang, text);
}

async function handleTranslate(res, body) {
  const groupCode = body.groupCode;
  const id = normalizeId(body.id);
  const targetLang = body.targetLang;
  if (!validateGroupCode(groupCode) || !id || !validateLang(targetLang)) {
    sendJson(res, 400, { ok: false, error: "bad_translate" });
    return;
  }
  const db = database();
  const { data: rows, error } = await db
    .from("chat_messages")
    .select(MESSAGE_COLUMNS)
    .eq("id", id)
    .eq("group_code", groupCode)
    .limit(1);
  if (error) throw error;
  const row = rows && rows[0];
  if (!row) {
    sendJson(res, 404, { ok: false, error: "not_found" });
    return;
  }
  if (row.kind === "join") {
    sendJson(res, 400, { ok: false, error: "not_translatable" });
    return;
  }
  const existing = await loadTranslations(db, [id], targetLang);
  const kept = serveStoredTranslation(row.body, existing.get(id) || null);
  if (kept && kept.status === "ok") {
    const reactionRows = await loadReactionRows(db, groupCode);
    const summary = reactionRows == null ? null : summarizeReactions(reactionRows, null);
    sendJson(res, 200, { ok: true, message: toMessage(row, kept, reactionsOn(summary, id)) });
    return;
  }
  const prepared = isEmojiOnly(row.body) ? null : maskEmoji(row.body);
  let record;
  if (!prepared) {
    record = {
      message_id: id,
      target_lang: targetLang,
      status: "ok",
      translation: row.body,
      source_lang: "unknown",
      same_language: true,
      updated_at: new Date().toISOString(),
    };
  } else {
    const parsed = await callQwen(prepared.masked, targetLang);
    // 占位还原后再判一次。模型和“译文等于原文”都不能把中文存成日语译文。
    const judged = parsed.ok
      ? judgeTranslation(row.body, targetLang, parsed.sourceLang, restoreEmoji(parsed.translation, prepared.tokens))
      : { ok: false };
    if (judged.ok) {
      record = {
        message_id: id,
        target_lang: targetLang,
        status: "ok",
        translation: judged.translation,
        source_lang: judged.sourceLang,
        same_language: judged.sameLanguage,
        updated_at: new Date().toISOString(),
      };
    } else {
      record = {
        message_id: id,
        target_lang: targetLang,
        status: "failed",
        translation: null,
        source_lang: null,
        same_language: false,
        updated_at: new Date().toISOString(),
      };
    }
  }
  const { error: upsertError } = await db.from("chat_translations").upsert(record, {
    onConflict: "message_id,target_lang",
  });
  if (upsertError) throw upsertError;
  const reactionRows = await loadReactionRows(db, groupCode);
  const summary = reactionRows == null ? null : summarizeReactions(reactionRows, null);
  sendJson(res, 200, {
    ok: true,
    message: toMessage(
      row,
      {
        status: record.status,
        translation: record.translation,
        source_lang: record.source_lang,
        same_language: record.same_language,
        target_lang: targetLang,
      },
      reactionsOn(summary, id),
    ),
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const path = routePath(url.pathname);
    if (req.method === "GET" && path === "/health") {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && path === "/cursor") {
      await handleCursor(res, url.searchParams.get("groupCode"));
      return;
    }
    if (req.method === "GET" && path === "/events") {
      await handleEvents(req, res, url);
      return;
    }
    if (req.method === "GET" && path === "/messages") {
      await handlePoll(res, url);
      return;
    }
    if (
      req.method === "POST" &&
      (path === "/messages" || path === "/translate" || path === "/join" || path === "/leave" || path === "/reactions" || path === "/admin/clear")
    ) {
      const body = await readJson(req);
      if (!body || typeof body !== "object") {
        sendJson(res, 400, { ok: false, error: "bad_json" });
        return;
      }
      if (path === "/messages") await handleSend(res, body);
      else if (path === "/join") await handleJoin(res, body);
      else if (path === "/leave") await handleLeave(res, body);
      else if (path === "/reactions") await handleReact(res, body);
      else if (path === "/admin/clear") await handleAdminClear(res, body);
      else await handleTranslate(res, body);
      return;
    }
    sendJson(res, 404, { ok: false, error: "not_found" });
  } catch (error) {
    const code = error && error.code === "database_unconfigured" ? "database_unconfigured" : "server_error";
    sendJson(res, code === "database_unconfigured" ? 503 : 500, { ok: false, error: code });
  }
});

server.listen(9000);
