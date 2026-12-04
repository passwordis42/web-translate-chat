const http = require("http");
const { URL } = require("url");
const cloudbase = require("@cloudbase/node-sdk");
const {
  decideSend,
  normalizeId,
  normalizeName,
  normalizeText,
  parseModelContent,
  retentionCutoff,
  routePath,
  validateGroupCode,
  validateLang,
} = require("./logic");

const QWEN_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
const QWEN_MODEL = "qwen3.8-flash";
const ENV_ID = "yishengstudio-001-d7d9opfc0d2452";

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

function toMessage(row, translation) {
  return {
    id: row.id,
    seq: Number(row.seq),
    text: row.body,
    createdAt: row.created_at,
    authorName: row.sender_name || null,
    translation: translation
      ? {
          status: translation.status,
          text: translation.translation,
          sourceLang: translation.source_lang || "unknown",
          sameLanguage: Boolean(translation.same_language),
          targetLang: translation.target_lang,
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
  const { error: messageError } = await db.from("chat_messages").delete().in("id", ids);
  if (messageError) throw messageError;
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
  sendJson(res, 200, { ok: true, seq });
}

async function handlePoll(res, url) {
  const groupCode = url.searchParams.get("groupCode");
  const targetLang = url.searchParams.get("targetLang") || "";
  const after = Number(url.searchParams.get("after"));
  if (!validateGroupCode(groupCode) || !Number.isInteger(after) || after < 0) {
    sendJson(res, 400, { ok: false, error: "bad_query" });
    return;
  }
  const db = database();
  await purgeExpired(db);
  const { data, error } = await db
    .from("chat_messages")
    .select("seq,id,group_code,body,sender_name,created_at")
    .eq("group_code", groupCode)
    .gt("seq", after)
    .order("seq", { ascending: true })
    .limit(50);
  if (error) throw error;
  const rows = data || [];
  const translations = await loadTranslations(
    db,
    rows.map((row) => row.id),
    targetLang,
  );
  sendJson(res, 200, {
    ok: true,
    messages: rows.map((row) => toMessage(row, translations.get(row.id) || null)),
  });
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
    .select("seq,id,group_code,body,sender_name,created_at")
    .eq("id", id)
    .limit(1);
  if (existingError) throw existingError;
  const existing = existingRows && existingRows[0];
  const decision = decideSend(existing, { groupCode, text });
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
    .insert({ id, group_code: groupCode, body: text, sender_name: authorName })
    .select("seq,id,group_code,body,sender_name,created_at");
  if (insertError) throw insertError;
  const row = inserted && inserted[0];
  if (!row) throw new Error("insert_empty");
  sendJson(res, 200, { ok: true, duplicate: false, message: toMessage(row, null) });
}

async function callQwen(text, targetLang) {
  const apiKey = process.env.QWEN_API_KEY;
  if (!apiKey) return { ok: false };
  const targetName = targetLang === "zh" ? "Chinese" : targetLang === "ja" ? "Japanese" : "English";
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
          content: [
            "You translate one chat message.",
            `Target language: ${targetName}.`,
            'Detect the source language as exactly one of: "zh", "ja", "en".',
            "If the message is already in the target language, set translation to the original text unchanged.",
            'Return only JSON: {"sourceLang":"zh","translation":"..."}',
            "No markdown and no extra words.",
          ].join(" "),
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
    .select("seq,id,group_code,body,sender_name,created_at")
    .eq("id", id)
    .eq("group_code", groupCode)
    .limit(1);
  if (error) throw error;
  const row = rows && rows[0];
  if (!row) {
    sendJson(res, 404, { ok: false, error: "not_found" });
    return;
  }
  const parsed = await callQwen(row.body, targetLang);
  const record = parsed.ok
    ? {
        message_id: id,
        target_lang: targetLang,
        status: "ok",
        translation: parsed.translation,
        source_lang: parsed.sourceLang,
        same_language: parsed.sameLanguage,
        updated_at: new Date().toISOString(),
      }
    : {
        message_id: id,
        target_lang: targetLang,
        status: "failed",
        translation: null,
        source_lang: null,
        same_language: false,
        updated_at: new Date().toISOString(),
      };
  const { error: upsertError } = await db.from("chat_translations").upsert(record, {
    onConflict: "message_id,target_lang",
  });
  if (upsertError) throw upsertError;
  sendJson(res, 200, {
    ok: true,
    message: toMessage(row, {
      status: record.status,
      translation: record.translation,
      source_lang: record.source_lang,
      same_language: record.same_language,
      target_lang: targetLang,
    }),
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
    if (req.method === "GET" && path === "/messages") {
      await handlePoll(res, url);
      return;
    }
    if (req.method === "POST" && (path === "/messages" || path === "/translate")) {
      const body = await readJson(req);
      if (!body || typeof body !== "object") {
        sendJson(res, 400, { ok: false, error: "bad_json" });
        return;
      }
      if (path === "/messages") await handleSend(res, body);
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
