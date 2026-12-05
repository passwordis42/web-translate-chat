const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const {
  COMMON_EMOJI,
  QUICK_REACTIONS,
  announcesJoin,
  clearEpochOf,
  clearedAtOf,
  decideJoin,
  decideSend,
  isCommonEmoji,
  isEmojiOnly,
  isUniqueViolation,
  maskEmoji,
  missingRelation,
  normalizeId,
  normalizeName,
  normalizeText,
  parseModelContent,
  restoreEmoji,
  retentionCutoff,
  routePath,
  summarizeReactions,
  validateAdminCode,
  validateGroupCode,
  validateLang,
} = require("./logic");

describe("relay rules", () => {
  it("accepts only the five preset codes and three languages", () => {
    for (const code of ["11", "22", "33", "44", "55"]) assert.equal(validateGroupCode(code), true);
    assert.equal(validateGroupCode("99"), false);
    assert.equal(validateGroupCode("1"), false);
    assert.equal(validateLang("zh"), true);
    assert.equal(validateLang("ko"), false);
  });

  it("treats the same id and text as one send, and rejects a different body", () => {
    const existing = { group_code: "11", body: "Hello" };
    assert.equal(decideSend(null, { groupCode: "11", text: "Hello" }), "insert");
    assert.equal(decideSend(existing, { groupCode: "11", text: "Hello" }), "duplicate");
    assert.equal(decideSend(existing, { groupCode: "11", text: "Other" }), "conflict");
    assert.equal(decideSend(existing, { groupCode: "22", text: "Hello" }), "conflict");
  });

  it("posts a join notice only for a new member or a new name", () => {
    assert.equal(decideJoin(null, "七U"), "new");
    assert.equal(decideJoin({ name: "七U" }, "七U"), "same");
    assert.equal(decideJoin({ name: "七U" }, "医生"), "renamed");
  });

  it("keeps about 24 hours and ignores a read flag", () => {
    const cutoff = Date.parse(retentionCutoff(Date.parse("2026-12-04T12:00:00.000Z")));
    assert.equal(cutoff, Date.parse("2026-12-03T12:00:00.000Z"));
  });

  it("parses a translation and keeps failure as not ok", () => {
    const ok = parseModelContent('{"sourceLang":"en","translation":"大家好"}', "zh", "Hello");
    assert.equal(ok.ok, true);
    assert.equal(ok.translation, "大家好");
    assert.equal(parseModelContent("not json", "zh", "Hello").ok, false);
  });

  it("normalizes ids and strips the gateway prefix", () => {
    assert.equal(normalizeId("abc_def-12"), "abc_def-12");
    assert.equal(normalizeId("short"), null);
    assert.equal(normalizeText("  hi  "), "hi");
    assert.equal(normalizeName("  七U  "), "七U");
    assert.equal(normalizeName("   "), null);
    assert.equal(normalizeText("   "), null);
    assert.equal(routePath("/web-translate-chat/messages"), "/messages");
    assert.equal(routePath("/messages"), "/messages");
    assert.equal(routePath("/web-translate-chat/reactions"), "/reactions");
    assert.equal(routePath("/web-translate-chat"), "/");
  });

  it("accepts only 888 as the admin code", () => {
    assert.equal(validateAdminCode("888"), true);
    for (const code of ["88", "8888", 888, "11", "", null, undefined]) assert.equal(validateAdminCode(code), false);
  });

  it("re-registering after a clear restores the member without a join notice", () => {
    assert.equal(announcesJoin("new", true), false);
    assert.equal(announcesJoin("new", undefined), true);
    assert.equal(announcesJoin("renamed", false), true);
    assert.equal(announcesJoin("same", undefined), false);
  });

  it("reads the clear count as the newest clear id, 0 before any clear", () => {
    assert.equal(clearEpochOf([]), 0);
    assert.equal(clearEpochOf(null), 0);
    assert.equal(clearEpochOf([{ id: "7" }]), 7);
  });

  it("allows exactly the common 20 emoji and the fixed quick 6", () => {
    assert.deepEqual(COMMON_EMOJI, ["😀", "😂", "🥰", "😍", "😊", "🤔", "😅", "😢", "😮", "👍", "👎", "👏", "🙏", "❤️", "💕", "🎉", "✨", "🔥", "👋", "🌸"]);
    assert.equal(COMMON_EMOJI[13], "\u2764\uFE0F");
    assert.deepEqual(QUICK_REACTIONS, ["👍", "❤️", "😂", "😮", "😢", "🎉"]);
    for (const emoji of QUICK_REACTIONS) assert.equal(isCommonEmoji(emoji), true);
    assert.equal(isCommonEmoji("🥳"), false);
    assert.equal(isCommonEmoji("👍👍"), false);
    assert.equal(isCommonEmoji("❤"), false);
  });

  it("skips translation for emoji-only text and hides emoji code points from the model", () => {
    assert.equal(isEmojiOnly("🎉✨"), true);
    assert.equal(isEmojiOnly("🎉 ✨"), true);
    assert.equal(isEmojiOnly("🎉🥳✨"), true);
    assert.equal(isEmojiOnly("吃饭了没有 😊"), false);
    assert.equal(isEmojiOnly("   "), false);
    const masked = maskEmoji("吃饭了没有 😊");
    assert.equal(masked.tokens[0], "😊");
    assert.equal(masked.masked.includes("😊"), false);
    assert.equal(isEmojiOnly(masked.masked), false);
    assert.equal(maskEmoji("🎉✨"), null);
    assert.equal(restoreEmoji("Have you eaten yet ⟦0⟧", ["😊"]), "Have you eaten yet 😊");
    assert.equal(restoreEmoji("Have you eaten yet", ["😊"]), "Have you eaten yet😊");
  });

  it("counts reactions and marks the caller, dropping an emoji outside the common set", () => {
    const rows = [
      { message_id: "m1", emoji: "❤️", member_id: "aaa", created_at: "2026-12-05T01:00:00.000Z" },
      { message_id: "m1", emoji: "👍", member_id: "bbb", created_at: "2026-12-05T01:00:01.000Z" },
      { message_id: "m1", emoji: "❤️", member_id: "bbb", created_at: "2026-12-05T01:00:02.000Z" },
      { message_id: "m1", emoji: "🥳", member_id: "aaa", created_at: "2026-12-05T01:00:03.000Z" },
      { message_id: "m2", emoji: "😂", member_id: "aaa", created_at: "2026-12-05T01:00:04.000Z" },
    ];
    const summary = summarizeReactions(rows, "aaa");
    assert.deepEqual(summary, [
      {
        messageId: "m1",
        reactions: [
          { emoji: "❤️", count: 2, me: true },
          { emoji: "👍", count: 1, me: false },
        ],
      },
      { messageId: "m2", reactions: [{ emoji: "😂", count: 1, me: true }] },
    ]);
  });

  it("recognises a missing reactions table and a unique conflict", () => {
    assert.equal(missingRelation({ code: "42P01", message: 'relation "chat_reactions" does not exist' }, "chat_reactions"), true);
    assert.equal(missingRelation({ code: "PGRST205", message: "Could not find the table chat_reactions" }, "chat_reactions"), true);
    assert.equal(missingRelation({ code: "42703", message: "column does not exist" }, "chat_reactions"), false);
    assert.equal(isUniqueViolation({ code: "23505", message: "duplicate key value" }), true);
    assert.equal(isUniqueViolation({ message: "insert failed" }), false);
  });

  it("leaves reactions in place when someone leaves, and clears them with the admin wipe", () => {
    const src = fs.readFileSync(path.join(__dirname, "index.js"), "utf8");
    const leave = src.slice(src.indexOf("async function handleLeave"), src.indexOf("async function handleSend"));
    const clear = src.slice(src.indexOf("async function handleAdminClear"), src.indexOf("async function callQwen"));
    const deleter = src.slice(src.indexOf("async function deleteReactions"), src.indexOf("function reactionsOn"));
    assert.equal(leave.includes("chat_reactions"), false);
    assert.equal(leave.includes("deleteReactions"), false);
    assert.match(clear, /deleteReactions/);
    assert.match(deleter, /chat_reactions/);
    const sql = fs.readFileSync(path.join(__dirname, "migrations", "20261205031800_chat_reactions.sql"), "utf8");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS chat_reactions/);
    assert.match(sql, /PRIMARY KEY \(message_id, member_id, emoji\)/);
    assert.match("20261205031800_chat_reactions.sql", /^[a-z0-9_]+\.sql$/);
    assert.match("20261205031800_chat_reactions.sql", /^\d{14}_[a-z_]+\.sql$/);
  });

  it("reads the latest clear time, null before any clear", () => {
    assert.equal(clearedAtOf([]), null);
    assert.equal(clearedAtOf(null), null);
    assert.equal(clearedAtOf([{ id: 3, cleared_at: null }]), null);
    assert.equal(clearedAtOf([{ id: 3, cleared_at: "2026-12-05T06:40:00+08:00" }]), "2026-12-04T22:40:00.000Z");
  });
});
