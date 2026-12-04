const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  announcesJoin,
  clearEpochOf,
  clearedAtOf,
  decideJoin,
  decideSend,
  normalizeId,
  normalizeName,
  normalizeText,
  parseModelContent,
  retentionCutoff,
  routePath,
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

  it("reads the latest clear time, null before any clear", () => {
    assert.equal(clearedAtOf([]), null);
    assert.equal(clearedAtOf(null), null);
    assert.equal(clearedAtOf([{ id: 3, cleared_at: null }]), null);
    assert.equal(clearedAtOf([{ id: 3, cleared_at: "2026-12-05T06:40:00+08:00" }]), "2026-12-04T22:40:00.000Z");
  });
});
