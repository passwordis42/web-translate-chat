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
  buildTranslationPrompt,
  judgeTranslation,
  parseModelContent,
  serveStoredTranslation,
  restoreEmoji,
  textIsTargetLanguage,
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

function modelJson(sourceLang, translation) {
  return JSON.stringify({ sourceLang, translation });
}

describe("translation direction", () => {
  it("does not treat shared kanji or Chinese sentences with Japanese names as Japanese", () => {
    for (const text of ["成功！", "成功", "北海道我也没有去过", "神社的话京都的有很多好看的地方"]) {
      assert.equal(textIsTargetLanguage(text, "ja"), false, text);
      assert.equal(textIsTargetLanguage(text, "zh"), true, text);
      const parsed = parseModelContent(modelJson("ja", text), "ja", text);
      assert.equal(parsed.ok, false, text);
    }
  });

  it("rejects Chinese output for a Japanese target even when sourceLang is zh", () => {
    const cases = [
      ["今年来了两次，还有一次是两年前", "今年已经来过两次了，还有一次是两年前"],
      ["真不错呢", "真不错呢"],
      ["哈哈哈哈的意思是wwwww", "哈哈哈哈的意思是wwwww"],
      ["chiyu Apex厉害吗", "chiyu Apex厉害吗"],
      ["chiyu Apex厉害吗", "chiyu Apex厉害不厉害"],
    ];
    for (const [original, translation] of cases) {
      const parsed = parseModelContent(modelJson("zh", translation), "ja", original);
      assert.equal(parsed.ok, false, original);
    }
  });

  it("rejects Chinese that only picked up a kana token", () => {
    for (const text of ["哈哈哈哈的意思是wwwwwね", "今年来了两次，还有一次是两年前ね"]) {
      const parsed = parseModelContent(modelJson("ja", text), "ja", text);
      assert.equal(parsed.ok, false, text);
    }
  });

  it("accepts a real Japanese translation and does not call it the same language", () => {
    const cases = [
      ["北海道我也没有去过", "北海道には行ったことがない"],
      ["成功！", "成功した"],
      ["真不错呢", "本当にいいね"],
      ["哈哈哈哈的意思是wwwww", "wwwwwという意味だよ"],
      ["chiyu Apex厉害吗", "chiyuのApexはすごい？"],
      ["神社的话京都的有很多好看的地方", "神社なら京都にきれいな所がたくさんある"],
      ["今年来了两次，还有一次是两年前", "今年は二回来た。もう一回は二年前だ"],
    ];
    for (const [original, translation] of cases) {
      assert.equal(textIsTargetLanguage(translation, "ja"), true, translation);
      const parsed = parseModelContent(modelJson("ja", translation), "ja", original);
      assert.equal(parsed.ok, true, original);
      assert.equal(parsed.sameLanguage, false, original);
      assert.equal(parsed.translation, translation);
      assert.equal(parsed.sourceLang, "zh", original);
    }
  });

  it("leaves genuine Japanese unchanged, and rejects that Japanese when the target is Chinese", () => {
    for (const text of ["こんにちは", "北海道には行ったことがない"]) {
      const same = parseModelContent(modelJson("ja", text), "ja", text);
      assert.equal(same.ok, true, text);
      assert.equal(same.sameLanguage, true, text);
      assert.equal(same.sourceLang, "ja", text);
      const copied = parseModelContent(modelJson("ja", text), "zh", text);
      assert.equal(copied.ok, false, text);
    }
    const judged = judgeTranslation("こんにちは 😊", "ja", "ja", "こんにちは 😊");
    assert.equal(judged.ok, true);
    assert.equal(judged.sameLanguage, true);
    const copiedWithEmoji = judgeTranslation("吃饭了没有 😊", "ja", "ja", "吃饭了没有 😊");
    assert.equal(copiedWithEmoji.ok, false);
    const translatedWithEmoji = judgeTranslation("吃饭了没有 😊", "ja", "zh", "ご飯食べた？ 😊");
    assert.equal(translatedWithEmoji.ok, true);
    assert.equal(translatedWithEmoji.sameLanguage, false);
    assert.equal(translatedWithEmoji.sourceLang, "zh");
    assert.equal(translatedWithEmoji.translation, "ご飯食べた？ 😊");
  });

  it("does not accept Chinese as an English translation", () => {
    assert.equal(parseModelContent(modelJson("zh", "你好"), "en", "你好").ok, false);
    const english = parseModelContent(modelJson("en", "Hello"), "en", "Hello");
    assert.equal(english.ok, true);
    assert.equal(english.sameLanguage, true);
    assert.equal(english.sourceLang, "en");
  });

  it("tells the model to translate into the target language", () => {
    const japanese = buildTranslationPrompt("ja");
    assert.match(japanese, /Target language: Japanese/);
    assert.match(japanese, /Do not return Chinese/);
    assert.match(japanese, /成功/);
    assert.match(japanese, /北海道/);
    assert.match(japanese, /神社/);
    assert.match(japanese, /京都/);
    assert.match(japanese, /kana/);
    assert.doesNotMatch(
      japanese,
      /If the message is already in the target language, set translation to the original text unchanged/,
    );
    const chinese = buildTranslationPrompt("zh");
    assert.match(chinese, /Target language: Chinese/);
    assert.match(chinese, /Do not return Japanese/);
    const english = buildTranslationPrompt("en");
    assert.match(english, /Do not return Chinese or Japanese/);

    const src = fs.readFileSync(path.join(__dirname, "index.js"), "utf8");
    assert.match(src, /buildTranslationPrompt\(targetLang\)/);
    assert.match(src, /judgeTranslation\(/);
    assert.equal(src.includes("parsed.sourceLang === targetLang || translation.trim() === row.body.trim()"), false);
    assert.equal(
      src.includes("If the message is already in the target language, set translation to the original text unchanged."),
      false,
    );
  });
});

function storedJa(translation, sourceLang, sameLanguage) {
  return {
    status: "ok",
    translation,
    source_lang: sourceLang,
    same_language: sameLanguage,
    target_lang: "ja",
  };
}

describe("stale stored translations", () => {
  it("does not serve a stored Japanese target that is still Chinese", () => {
    const cases = [
      ["成功！", "成功！", "ja", true],
      ["成功", "成功", "ja", true],
      ["北海道我也没有去过", "北海道我也没有去过", "ja", true],
      ["神社的话京都的有很多好看的地方", "神社的话京都的有很多好看的地方", "ja", true],
      ["真不错呢", "真不错呢", "zh", true],
      ["今年来了两次，还有一次是两年前", "今年已经来过两次了，还有一次是两年前", "zh", false],
      ["哈哈哈哈的意思是wwwww", "哈哈哈哈的意思是wwwwwね", "ja", false],
      ["今年来了两次，还有一次是两年前", "今年来了两次，还有一次是两年前ね", "ja", false],
      ["chiyu Apex厉害吗", "chiyu Apex厉害吗", "zh", true],
    ];
    for (const [original, translation, sourceLang, sameLanguage] of cases) {
      assert.equal(serveStoredTranslation(original, storedJa(translation, sourceLang, sameLanguage)), null, original);
    }
  });

  it("keeps a stored translation that still passes, and keeps a failed row as failed", () => {
    const translated = storedJa("北海道には行ったことがない", "zh", false);
    assert.equal(serveStoredTranslation("北海道我也没有去过", translated), translated);
    const same = storedJa("こんにちは", "ja", true);
    assert.equal(serveStoredTranslation("こんにちは", same), same);
    const paraphrased = storedJa("本当にいいね", "zh", false);
    assert.equal(serveStoredTranslation("真不错呢", paraphrased), paraphrased);
    const failed = { status: "failed", translation: null, source_lang: null, same_language: false, target_lang: "ja" };
    assert.equal(serveStoredTranslation("真不错呢", failed), failed);
    assert.equal(serveStoredTranslation("真不错呢", null), null);
  });

  it("checks stored rows on read and before calling the model again, without writing on poll", () => {
    const src = fs.readFileSync(path.join(__dirname, "index.js"), "utf8");
    const toMessage = src.slice(src.indexOf("function toMessage"), src.indexOf("async function purgeExpired"));
    const poll = src.slice(src.indexOf("async function handlePoll"), src.indexOf("async function handleEvents"));
    const events = src.slice(src.indexOf("async function handleEvents"), src.indexOf("async function handleJoin"));
    const translate = src.slice(src.indexOf("async function handleTranslate"), src.indexOf("const server"));
    assert.match(toMessage, /serveStoredTranslation\(row\.body, translation\)/);
    assert.equal(poll.includes("upsert"), false);
    assert.equal(poll.includes("callQwen"), false);
    assert.equal(events.includes("upsert"), false);
    assert.equal(events.includes("callQwen"), false);
    const serveAt = translate.indexOf("serveStoredTranslation");
    const qwenAt = translate.indexOf("callQwen");
    assert.ok(serveAt >= 0 && qwenAt > serveAt);
    assert.match(translate, /kept\.status === "ok"/);
  });
});
