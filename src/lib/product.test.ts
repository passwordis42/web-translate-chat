import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COPY, GROUP_NAMES, JA_PHRASES, OPTION_LABEL, emojiName, phrasesFor, reactionLabel, translatedLabel } from "./i18n";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  LOCAL_EXPORT_FILENAME,
  collectLocalExport,
  deliverLocalExport,
  exportBrowserHistory,
  parseStoredRaw,
  type ExportDeliveryEnv,
} from "./export-local";
import { POLL_INTERVAL_MS, pollDelay } from "./relay";
import {
  APP_NAME,
  GROUPS,
  COMMON_EMOJI,
  QUICK_REACTIONS,
  applyReactionToggle,
  applyTranslation,
  clearedSince,
  codeMatches,
  isBlank,
  isEmojiOnly,
  chatShellFrame,
  keepAfterClear,
  maskEmoji,
  mergeRelayMessages,
  messagesForViewerLanguage,
  normalizeStored,
  parseModelContent,
  textIsTargetLanguage,
  readCodeEntry,
  readCodeFromCookie,
  restoreEmoji,
  shouldRequestTranslation,
  showsEmptyState,
  shouldShowUiLanguageModal,
  speakerName,
  wantsThirdDigit,
  type ChatMessage,
} from "./logic";

const sample: ChatMessage = {
  id: "m1",
  kind: "text",
  mine: true,
  text: "Hello",
  sourceLang: "unknown",
  translation: null,
  targetLang: "zh",
  status: "pending",
  sameLanguage: false,
  createdAt: 1,
  seq: null,
  delivery: "sent",
  authorName: null,
};

describe("groups and codes", () => {
  it("keeps the provisional order 11 through 55", () => {
    assert.deepEqual(
      GROUPS.map((group) => group.code),
      ["11", "22", "33", "44", "55"],
    );
  });

  it("rejects a wrong code and a short code", () => {
    assert.equal(codeMatches("g1", "11"), "ok");
    assert.equal(codeMatches("g1", "22"), "wrong");
    assert.equal(codeMatches("g2", "22"), "ok");
    assert.equal(codeMatches("g1", "1"), "short");
    assert.equal(codeMatches("g1", "ab"), "short");
  });

  it("does not use the code as a group name", () => {
    for (const names of Object.values(GROUP_NAMES)) {
      for (const name of names) {
        assert.equal(GROUPS.some((group) => group.code === name), false);
      }
    }
  });
});

describe("admin code and clears", () => {
  it("opens a third box only after 88, never for a real group code", () => {
    assert.equal(wantsThirdDigit("88"), true);
    for (const code of ["11", "22", "33", "44", "55", "89", "8", ""]) assert.equal(wantsThirdDigit(code), false);
  });

  it("888 is the admin code from any group, two-digit codes behave as before", () => {
    for (const group of GROUPS) {
      assert.equal(readCodeEntry(group.id, "888"), "admin");
      assert.equal(readCodeEntry(group.id, group.code), "ok");
    }
    assert.equal(readCodeEntry("g1", "88"), "wrong");
    assert.equal(readCodeEntry("g1", "8"), "short");
    assert.equal(readCodeEntry("g1", "889"), "wrong");
  });

  it("resets only when the cloud clear count differs from what this browser saw", () => {
    assert.equal(clearedSince(null, null), false);
    assert.equal(clearedSince(2, null), false);
    assert.equal(clearedSince(null, 0), false);
    assert.equal(clearedSince(null, 1), true);
    assert.equal(clearedSince(1, 1), false);
    assert.equal(clearedSince(1, 2), true);
  });

  it("without a stored clear count, drops only local records from before the clear time", () => {
    const clearedAt = "2026-12-04T22:40:00.000Z";
    const at = Date.parse(clearedAt);
    const list = [
      { ...sample, id: "old", createdAt: at - 1 },
      { ...sample, id: "same", createdAt: at },
      { ...sample, id: "new", createdAt: at + 5000 },
    ];
    assert.deepEqual(keepAfterClear(list, clearedAt).map((item) => item.id), ["same", "new"]);
    assert.deepEqual(keepAfterClear(list, null), []);
    assert.deepEqual(keepAfterClear(list, "not a time"), []);
  });
});

describe("interface language", () => {
  it("always asks again, and only offers three languages", () => {
    assert.equal(shouldShowUiLanguageModal(), true);
    assert.deepEqual(Object.keys(OPTION_LABEL), ["zh", "ja", "en"]);
    assert.deepEqual(Object.keys(COPY), ["zh", "ja", "en"]);
    const blob = JSON.stringify({ COPY, OPTION_LABEL, GROUP_NAMES });
    for (const word of ["韩语", "한국어", "西班牙语", "Español", "越南语", "Tiếng Việt"]) {
      assert.equal(blob.includes(word), false);
    }
  });

  it("uses different interface copy in each language", () => {
    assert.notEqual(COPY.zh.pickTitle, COPY.en.pickTitle);
    assert.notEqual(COPY.zh.pickTitle, COPY.ja.pickTitle);
    assert.equal(COPY.zh.confirm, "确定");
    assert.equal(COPY.ja.confirm, "確定");
    assert.equal(COPY.en.confirm, "OK");
  });
});

describe("messages", () => {
  it("does not send blank text", () => {
    assert.equal(isBlank("   \n"), true);
    assert.equal(isBlank("你好"), false);
  });

  it("keeps the original when translation fails", () => {
    const failed = applyTranslation(sample, { ok: false });
    assert.equal(failed.text, "Hello");
    assert.equal(failed.status, "failed");
    assert.equal(failed.translation, null);
  });

  it("puts a translation under the same original", () => {
    const parsed = parseModelContent(
      '{"sourceLang":"en","translation":"大家好"}',
      "zh",
      "Hello",
    );
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const next = applyTranslation(sample, parsed);
    assert.equal(next.text, "Hello");
    assert.equal(next.translation, "大家好");
    assert.equal(next.sameLanguage, false);
  });

  it("keeps both lines when the languages match", () => {
    const parsed = parseModelContent(
      '{"sourceLang":"zh","translation":"你好"}',
      "zh",
      "你好",
    );
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.sameLanguage, true);
    assert.match(translatedLabel("zh", "zh", true), /与原文同语言/);
  });

  it("turns an interrupted pending message into a failure and keeps the text", () => {
    const stored = normalizeStored([sample, { nope: true }]);
    assert.equal(stored.length, 1);
    assert.equal(stored[0]?.text, "Hello");
    assert.equal(stored[0]?.status, "failed");
  });
});

function modelJson(sourceLang: string, translation: string): string {
  return JSON.stringify({ sourceLang, translation });
}

describe("translation direction", () => {
  it("does not treat shared kanji or Chinese sentences with Japanese names as Japanese", () => {
    for (const text of ["成功！", "成功", "北海道我也没有去过", "神社的话京都的有很多好看的地方"]) {
      assert.equal(textIsTargetLanguage(text, "ja"), false, text);
      assert.equal(textIsTargetLanguage(text, "zh"), true, text);
      const parsed = parseModelContent(modelJson("ja", text), "ja", text);
      assert.equal(parsed.ok, false, text);
      const next = applyTranslation({ ...sample, mine: false, text }, parsed);
      assert.equal(next.text, text);
      assert.equal(next.translation, null);
      assert.equal(next.status, "failed");
    }
  });

  it("rejects Chinese output for a Japanese target even when sourceLang is zh", () => {
    const cases = [
      ["今年来了两次，还有一次是两年前", "今年已经来过两次了，还有一次是两年前"],
      ["真不错呢", "真不错呢"],
      ["哈哈哈哈的意思是wwwww", "哈哈哈哈的意思是wwwww"],
      ["chiyu Apex厉害吗", "chiyu Apex厉害吗"],
      ["chiyu Apex厉害吗", "chiyu Apex厉害不厉害"],
    ] as const;
    for (const [original, translation] of cases) {
      const parsed = parseModelContent(modelJson("zh", translation), "ja", original);
      assert.equal(parsed.ok, false, original);
    }
  });

  it("rejects Chinese that only picked up a kana token", () => {
    for (const text of ["哈哈哈哈的意思是wwwwwね", "今年来了两次，还有一次是两年前ね"]) {
      assert.equal(parseModelContent(modelJson("ja", text), "ja", text).ok, false, text);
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
    ] as const;
    for (const [original, translation] of cases) {
      assert.equal(textIsTargetLanguage(translation, "ja"), true, translation);
      const parsed = parseModelContent(modelJson("ja", translation), "ja", original);
      assert.equal(parsed.ok, true, original);
      if (!parsed.ok) continue;
      assert.equal(parsed.sameLanguage, false, original);
      assert.equal(parsed.translation, translation);
      assert.equal(parsed.sourceLang, "zh", original);
      const next = applyTranslation({ ...sample, mine: false, text: original, targetLang: "ja" }, parsed);
      assert.equal(next.text, original);
      assert.equal(next.translation, translation);
      assert.equal(next.sameLanguage, false);
    }
  });

  it("leaves genuine Japanese unchanged, and rejects that Japanese when the target is Chinese", () => {
    for (const text of ["こんにちは", "北海道には行ったことがない"]) {
      const same = parseModelContent(modelJson("ja", text), "ja", text);
      assert.equal(same.ok, true, text);
      if (!same.ok) continue;
      assert.equal(same.sameLanguage, true, text);
      assert.equal(same.sourceLang, "ja", text);
      assert.equal(parseModelContent(modelJson("ja", text), "zh", text).ok, false, text);
    }
  });

  it("does not accept Chinese as an English translation", () => {
    assert.equal(parseModelContent(modelJson("zh", "你好"), "en", "你好").ok, false);
    const english = parseModelContent(modelJson("en", "Hello"), "en", "Hello");
    assert.equal(english.ok, true);
    if (!english.ok) return;
    assert.equal(english.sameLanguage, true);
    assert.equal(english.sourceLang, "en");
  });
});

function storedJaMessage(original: string, translation: string, sourceLang: "zh" | "ja", sameLanguage: boolean) {
  return {
    id: `stale-${original}`,
    seq: 8,
    text: original,
    createdAt: "2026-12-05T08:00:00.000Z",
    translation: {
      status: "ok" as const,
      text: translation,
      sourceLang,
      sameLanguage,
      targetLang: "ja" as const,
    },
  };
}

describe("stale stored translations", () => {
  const staleCases = [
    ["成功！", "成功！", "ja", true],
    ["成功", "成功", "ja", true],
    ["北海道我也没有去过", "北海道我也没有去过", "ja", true],
    ["神社的话京都的有很多好看的地方", "神社的话京都的有很多好看的地方", "ja", true],
    ["真不错呢", "真不错呢", "zh", true],
    ["今年来了两次，还有一次是两年前", "今年已经来过两次了，还有一次是两年前", "zh", false],
    ["哈哈哈哈的意思是wwwww", "哈哈哈哈的意思是wwwwwね", "ja", false],
    ["今年来了两次，还有一次是两年前", "今年来了两次，还有一次是两年前ね", "ja", false],
    ["chiyu Apex厉害吗", "chiyu Apex厉害吗", "zh", true],
  ] as const;

  it("invalidates a stored Japanese target that is still Chinese and asks for a translation again", () => {
    for (const [original, translation, sourceLang, sameLanguage] of staleCases) {
      const remote = storedJaMessage(original, translation, sourceLang, sameLanguage);
      const merged = mergeRelayMessages([], [remote], new Set(), "ja");
      assert.equal(merged.messages[0]?.status, "pending", original);
      assert.equal(merged.messages[0]?.translation, null, original);
      assert.equal(shouldRequestTranslation(merged.messages[0]!), true, original);
      const cached = normalizeStored([
        {
          ...sample,
          id: `local-${original}`,
          mine: false,
          text: original,
          sourceLang,
          translation,
          targetLang: "ja",
          status: "ok",
          sameLanguage,
          delivery: "sent",
          seq: 8,
        },
      ]);
      assert.equal(cached[0]?.status, "pending", original);
      assert.equal(cached[0]?.translation, null, original);
      assert.equal(shouldRequestTranslation(cached[0]!), true, original);
    }
  });

  it("keeps a genuine Japanese translation and does not request it again", () => {
    const remote = storedJaMessage("北海道我也没有去过", "北海道には行ったことがない", "zh", false);
    const merged = mergeRelayMessages([], [remote], new Set(), "ja");
    assert.equal(merged.messages[0]?.status, "ok");
    assert.equal(merged.messages[0]?.translation, "北海道には行ったことがない");
    assert.equal(merged.messages[0]?.sameLanguage, false);
    assert.equal(shouldRequestTranslation(merged.messages[0]!), false);
    const cached = normalizeStored([
      {
        ...sample,
        mine: false,
        text: "真不错呢",
        sourceLang: "zh",
        translation: "本当にいいね",
        targetLang: "ja",
        status: "ok",
        sameLanguage: false,
        delivery: "sent",
        seq: 9,
      },
    ]);
    assert.equal(cached[0]?.status, "ok");
    assert.equal(cached[0]?.translation, "本当にいいね");
    assert.equal(shouldRequestTranslation(cached[0]!), false);
    const already = normalizeStored([
      {
        ...sample,
        mine: false,
        text: "こんにちは",
        sourceLang: "ja",
        translation: "こんにちは",
        targetLang: "ja",
        status: "ok",
        sameLanguage: true,
        delivery: "sent",
        seq: 10,
      },
    ]);
    assert.equal(already[0]?.status, "ok");
    assert.equal(already[0]?.translation, "こんにちは");
    assert.equal(already[0]?.sameLanguage, true);
    assert.equal(shouldRequestTranslation(already[0]!), false);
  });

  it("does not add a translation layer for the sender's own message or a pure-emoji message", () => {
    const own = storedJaMessage("真不错呢", "真不错呢", "ja", true);
    const merged = mergeRelayMessages([], [own], new Set([own.id]), "ja");
    assert.equal(merged.messages[0]?.mine, true);
    assert.equal(merged.messages[0]?.translation, null);
    assert.equal(shouldRequestTranslation(merged.messages[0]!), false);
    const emoji = normalizeStored([
      {
        ...sample,
        mine: false,
        text: "🎉✨",
        translation: "🎉✨",
        targetLang: "ja",
        status: "ok",
        sameLanguage: true,
        delivery: "sent",
        seq: 11,
      },
    ]);
    assert.equal(emoji[0]?.status, "ok");
    assert.equal(shouldRequestTranslation(emoji[0]!), false);
  });
});

describe("cookie", () => {
  it("reads only a known group code", () => {
    assert.equal(readCodeFromCookie("wtc_group=22"), "22");
    assert.equal(readCodeFromCookie("other=1; wtc_group=44"), "44");
    assert.equal(readCodeFromCookie("wtc_group=99"), null);
    assert.equal(readCodeFromCookie(""), null);
  });
});

describe("relay merge", () => {
  it("does not create a second bubble for the same id", () => {
    const remote = {
      id: "m1",
      seq: 4,
      text: "Hello",
      createdAt: "2026-12-04T12:00:00.000Z",
      translation: {
        status: "ok" as const,
        text: "大家好",
        sourceLang: "en" as const,
        sameLanguage: false,
        targetLang: "zh" as const,
      },
    };
    const local = { ...sample, mine: false };
    const once = mergeRelayMessages([local], [remote], new Set(), "zh");
    const twice = mergeRelayMessages(once.messages, [remote], new Set(), "zh");
    assert.equal(twice.messages.length, 1);
    assert.equal(twice.messages[0]?.translation, "大家好");
    assert.equal(twice.messages[0]?.delivery, "sent");
    assert.equal(twice.cursor, 4);
  });

  it("does not advance the receive cursor from a local send outside this page", () => {
    const mine: ChatMessage = { ...sample, id: "mine", seq: 90, text: "我刚发出去" };
    const merged = mergeRelayMessages([mine], [], new Set(["mine"]), "zh");
    assert.equal(merged.cursor, null);
    assert.equal(merged.messages.length, 1);
    assert.equal(merged.messages[0]?.seq, 90);
  });

  it("stops the receive cursor at this page when a newer local send exists", () => {
    const mine: ChatMessage = { ...sample, id: "mine", seq: 90, text: "我刚发出去" };
    const page = [11, 12].map((seq) => ({
      id: `earlier-${seq}`,
      seq,
      text: `前面${seq}`,
      createdAt: "2026-12-04T12:00:02.000Z",
      translation: null,
    }));
    const merged = mergeRelayMessages([mine], page, new Set(["mine"]), "zh");
    assert.equal(merged.cursor, 12);
    assert.equal(merged.messages.length, 3);
    assert.equal(new Set(merged.messages.map((message) => message.id)).size, 3);
  });

  it("adds another device's message once", () => {
    const remote = {
      id: "other",
      seq: 5,
      text: "新消息",
      createdAt: "2026-12-04T12:00:01.000Z",
      translation: null,
    };
    const merged = mergeRelayMessages([], [remote, remote], new Set(), "en");
    assert.equal(merged.messages[0]?.targetLang, "en");
    assert.equal(merged.messages[0]?.status, "pending");
    assert.equal(shouldRequestTranslation(merged.messages[0]!), true);
    assert.equal(merged.messages.length, 1);
    assert.equal(merged.messages[0]?.mine, false);
    assert.equal(merged.messages[0]?.text, "新消息");
  });
});

describe("names and viewer language", () => {
  it("translates someone else's message into the language selected on this device", () => {
    const remote = {
      id: "other",
      seq: 2,
      text: "你能看到我的对话吗",
      createdAt: "2026-12-04T12:00:01.000Z",
      translation: null,
      authorName: "七U",
    };
    const merged = mergeRelayMessages([], [remote], new Set(), "en");
    assert.equal(merged.messages[0]?.targetLang, "en");
    assert.equal(merged.messages[0]?.status, "pending");
    assert.equal(merged.messages[0]?.mine, false);
    assert.equal(speakerName(merged.messages[0]!, "我", "群里的人"), "七U");
    assert.equal(shouldRequestTranslation(merged.messages[0]!), true);
  });

  it("does not translate the sender's own message on this device", () => {
    const remote = {
      id: "mine",
      seq: 3,
      text: "你是谁啊",
      createdAt: "2026-12-04T12:00:00.000Z",
      translation: {
        status: "ok" as const,
        text: "Who are you?",
        sourceLang: "zh" as const,
        sameLanguage: false,
        targetLang: "en" as const,
      },
      authorName: "七U",
    };
    const merged = mergeRelayMessages([], [remote], new Set(["mine"]), "en");
    assert.equal(merged.messages[0]?.mine, true);
    assert.equal(merged.messages[0]?.translation, null);
    assert.equal(shouldRequestTranslation(merged.messages[0]!), false);
    assert.equal(speakerName({ mine: true, authorName: null }, "我", "群里的人"), "我");
    assert.equal(speakerName({ mine: false, authorName: null }, "我", "群里的人"), "群里的人");
  });

  it("names the page in the interface language", () => {
    assert.equal(APP_NAME, "kai和chiyu 的专属翻译器");
    assert.equal(COPY.zh.appName, "kai和chiyu 的专属翻译器");
    assert.equal(COPY.ja.appName, "kaiとchiyuの専属翻訳器");
    assert.equal(COPY.en.appName, "kai and chiyu's Exclusive Translator");
  });

  it("has no stray long-vowel mark before a particle in Japanese copy", () => {
    const ja = Object.values(COPY.ja).filter((value): value is string => typeof value === "string");
    for (const text of [...ja, ...GROUP_NAMES.ja]) {
      assert.doesNotMatch(text, /[ー一](?:に|へ|を)入る|グループー/, text);
    }
  });
});

describe("join notices", () => {
  const notice = {
    id: "join-1",
    seq: 7,
    kind: "join" as const,
    text: "chiyu",
    createdAt: "2026-12-05T08:00:00.000Z",
    translation: null,
    authorName: "chiyu",
  };

  it("keeps a join notice from another device as a notice, without asking for a translation", () => {
    const merged = mergeRelayMessages([], [notice], new Set(), "ja");
    assert.equal(merged.messages.length, 1);
    assert.equal(merged.messages[0]?.kind, "join");
    assert.equal(merged.messages[0]?.authorName, "chiyu");
    assert.equal(merged.messages[0]?.translation, null);
    assert.equal(shouldRequestTranslation(merged.messages[0]!), false);
    assert.equal(merged.cursor, 7);
  });

  it("hides the empty chat hint once a join notice is in the list", () => {
    const merged = mergeRelayMessages([], [notice], new Set(), "zh");
    assert.equal(showsEmptyState([], null), true);
    assert.equal(showsEmptyState([], []), true);
    assert.equal(showsEmptyState(merged.messages, null), false);
    assert.equal(showsEmptyState([...merged.messages, sample], []), false);
  });

  it("hides the empty chat hint when the member list already has people", () => {
    const members = [{ name: "甲核", joinedAt: "2026-12-05T08:00:00.000Z", you: false }];
    assert.equal(showsEmptyState([], members), false);
  });

  it("puts the entered name into the notice copy in every interface language", () => {
    assert.match(COPY.zh.joinedNote("chiyu"), /chiyu/);
    assert.match(COPY.ja.joinedNote("chiyu"), /chiyu/);
    assert.match(COPY.en.joinedNote("chiyu"), /chiyu/);
  });

  it("keeps older stored messages as normal text messages", () => {
    const legacy = { ...sample, status: "ok" } as Record<string, unknown>;
    delete legacy.kind;
    const stored = normalizeStored([legacy]);
    assert.equal(stored[0]?.kind, "text");
  });
});

describe("Japanese line breaks", () => {
  it("splits the Japanese copy into phrases that join back to the exact text", () => {
    for (const [key, phrases] of Object.entries(JA_PHRASES)) {
      assert.equal(phrases!.join(""), COPY.ja[key as keyof typeof COPY.ja]);
    }
    assert.deepEqual(phrasesFor("ja", "back"), ["グループ一覧", "へ戻る"]);
    assert.equal(phrasesFor("zh", "back"), null);
    assert.deepEqual(phrasesFor("ja", "leave"), ["退出する"]);
    assert.deepEqual([COPY.zh.leave, COPY.ja.leave, COPY.en.leave], ["退出", "退出する", "Leave"]);
    assert.equal(phrasesFor("en", "typingOnly"), null);
  });
});

describe("public source", () => {
  it("does not put a key or a direct Qwen call in the page source", () => {
    const root = path.join(process.cwd(), "src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else files.push(full);
      }
    };
    walk(root);
    const blob = files
      .filter((file) => /\.(ts|tsx|css|svg|json|md)$/.test(file))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    const qwenHost = ["dashscope", "aliyuncs.com"].join(".");
    assert.equal(blob.includes(qwenHost), false);
    assert.equal(blob.includes(["sk", "-"].join("")), false);
  });
});

describe("emoji and reactions", () => {
  it("uses the approved 20 emoji and the quick 6", () => {
    assert.deepEqual(
      [...COMMON_EMOJI],
      ["😀", "😂", "🥰", "😍", "😊", "🤔", "😅", "😢", "😮", "👍", "👎", "👏", "🙏", "❤️", "💕", "🎉", "✨", "🔥", "👋", "🌸"],
    );
    assert.deepEqual([...QUICK_REACTIONS], ["👍", "❤️", "😂", "😮", "😢", "🎉"]);
  });

  it("does not ask for a translation of a pure-emoji message, including one from someone else", () => {
    const remote = {
      id: "emo",
      seq: 8,
      text: "🎉✨",
      createdAt: "2026-12-05T03:00:00.000Z",
      translation: null,
      reactions: [{ emoji: "❤️", count: 2, me: true }],
    };
    const merged = mergeRelayMessages([], [remote], new Set(), "en");
    assert.equal(isEmojiOnly("🎉✨"), true);
    assert.equal(isEmojiOnly("吃饭了没有 😊"), false);
    assert.equal(merged.messages[0]?.status, "ok");
    assert.equal(merged.messages[0]?.translation, null);
    assert.equal(shouldRequestTranslation(merged.messages[0]!), false);
    assert.deepEqual(merged.messages[0]?.reactions, [{ emoji: "❤️", count: 2, me: true }]);
    const retargeted = messagesForViewerLanguage(merged.messages, "ja");
    assert.equal(retargeted[0]?.status, "ok");
    assert.equal(shouldRequestTranslation(retargeted[0]!), false);
  });

  it("keeps emoji out of the text that would be translated and puts them back", () => {
    const masked = maskEmoji("吃饭了没有 😊");
    assert.ok(masked);
    if (!masked) return;
    assert.equal(masked.masked.includes("😊"), false);
    assert.equal(restoreEmoji("Have you eaten yet ⟦0⟧", masked.tokens), "Have you eaten yet 😊");
  });

  it("toggles the caller's own reaction off and drops the chip at zero", () => {
    const once = applyReactionToggle([], "👍");
    assert.deepEqual(once, [{ emoji: "👍", count: 1, me: true }]);
    const twice = applyReactionToggle(once, "👍");
    assert.deepEqual(twice, []);
    const others = applyReactionToggle([{ emoji: "👍", count: 2, me: true }], "👍");
    assert.deepEqual(others, [{ emoji: "👍", count: 1, me: false }]);
  });

  it("does not let an empty echo wipe reactions already on the bubble", () => {
    const local: ChatMessage = {
      ...sample,
      id: "m1",
      mine: false,
      delivery: "sent",
      status: "ok",
      seq: 4,
      reactions: [{ emoji: "😂", count: 1, me: true }],
    };
    const echo = {
      id: "m1",
      seq: 4,
      text: "Hello",
      createdAt: "2026-12-04T12:00:00.000Z",
      translation: null,
      reactions: [],
    };
    const merged = mergeRelayMessages([local], [echo], new Set(), "zh");
    assert.deepEqual(merged.messages[0]?.reactions, [{ emoji: "😂", count: 1, me: true }]);
    const fresh = mergeRelayMessages(
      [],
      [{ ...echo, reactions: [{ emoji: "👍", count: 3, me: false }] }],
      new Set(),
      "zh",
    );
    assert.equal(fresh.messages[0]?.reactions?.[0]?.count, 3);
  });

  it("reads a reaction chip in all three interface languages", () => {
    assert.equal(reactionLabel("zh", "❤️", 2, true), "爱心，2 人，你已反应");
    assert.equal(reactionLabel("ja", "❤️", 2, true), "ハート、2件、自分が反応済み");
    assert.equal(reactionLabel("en", "❤️", 2, true), "Red heart, 2, you reacted");
    assert.equal(emojiName("zh", "🌸"), "小花");
    assert.equal(COPY.zh.emojiTitle, "表情");
    assert.equal(COPY.ja.emojiTitle, "絵文字");
    assert.equal(COPY.en.emojiTitle, "Emoji");
    assert.equal(COPY.zh.emojiNote, "常用表情 · 表情本身不翻译");
    assert.match(COPY.zh.typingOnly, /表情可点左侧插入/);
  });
});

describe("keyboard shell", () => {
  it("fills the screen when the keyboard is closed", () => {
    assert.deepEqual(chatShellFrame(844, 844, 0, 844), { top: 0, height: 844, keyboardOpen: false });
    assert.deepEqual(chatShellFrame(844, 780, 0, 844).keyboardOpen, false);
  });

  it("shrinks the shell to the visible area so the composer sits on the keyboard, without a separate lift", () => {
    const frame = chatShellFrame(844, 360, 0, 844);
    assert.deepEqual(frame, { top: 0, height: 360, keyboardOpen: true });
    assert.ok(frame.height < 844);
  });

  it("follows a panned visual viewport instead of translating the composer to the top", () => {
    const frame = chatShellFrame(844, 390, 280, 844);
    assert.equal(frame.top, 280);
    assert.equal(frame.height, 390);
    assert.equal(frame.top + frame.height, 670);
  });

  it("keeps the previous height when the viewport reading collapses", () => {
    assert.deepEqual(chatShellFrame(844, 40, 0, 844), { top: 0, height: 844, keyboardOpen: false });
    assert.deepEqual(chatShellFrame(844, Number.NaN, 0, 700).height, 700);
  });
});

describe("polling", () => {
  it("pulls every 500 ms while the tab is visible and stops while it is hidden", () => {
    assert.equal(POLL_INTERVAL_MS, 500);
    assert.equal(pollDelay("visible"), 500);
    assert.equal(pollDelay("hidden"), null);
  });
});

function memoryStore(records: Record<string, string>, writes: { n: number }) {
  const keys = Object.keys(records);
  return {
    get length() {
      return keys.length;
    },
    key(index: number) {
      return keys[index] ?? null;
    },
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(records, key) ? records[key] : null;
    },
    setItem() {
      writes.n += 1;
    },
    removeItem() {
      writes.n += 1;
    },
    clear() {
      writes.n += 1;
    },
  };
}

describe("local history export", () => {
  const pending = {
    id: "m-pending",
    kind: "text",
    mine: false,
    text: "hello",
    sourceLang: "en",
    translation: "你好",
    targetLang: "zh",
    status: "pending",
    sameLanguage: false,
    createdAt: 5,
    seq: 1,
    delivery: "sent",
    authorName: "kai",
    untouched: "raw-field",
  };
  const history = JSON.stringify([pending]);
  const own = JSON.stringify(["id-1", 2, null]);

  function stores() {
    const writes = { n: 0 };
    const local = memoryStore(
      {
        wtc_history_g1: history,
        wtc_history_g2: "[]",
        wtc_cursor_g1: "40",
        wtc_clear_g3: "2",
        wtc_own_g1: own,
        wtc_ui_lang: "zh",
        wtc_tr_lang: "ja",
        wtc_member_id: "member-1",
        other_app: "leave-me",
      },
      writes,
    );
    const session = memoryStore({ wtc_display_name: "kai", wtc_other: "skip" }, writes);
    return { writes, local, session };
  }

  it("reads raw wtc_ values and does not normalize or reshape message objects", () => {
    const { writes, local, session } = stores();
    const doc = collectLocalExport({
      local,
      session,
      origin: "https://example.test",
      exportedAt: "2026-12-07T00:00:00.000Z",
    });
    assert.equal(writes.n, 0);
    assert.equal(doc.exportedAt, "2026-12-07T00:00:00.000Z");
    assert.equal(doc.origin, "https://example.test");
    assert.equal("other_app" in doc.items, false);
    assert.equal(doc.items.wtc_cursor_g1, "40");
    assert.equal(doc.items.wtc_ui_lang, "zh");
    assert.equal(doc.items.wtc_member_id, "member-1");
    assert.deepEqual(doc.items.wtc_history_g1, JSON.parse(history));
    assert.equal((doc.items.wtc_history_g1 as { untouched: string }[])[0]?.untouched, "raw-field");
    assert.equal((doc.items.wtc_history_g1 as { status: string }[])[0]?.status, "pending");
    assert.equal((doc.items.wtc_history_g1 as { translation: string }[])[0]?.translation, "你好");
    assert.notDeepEqual(doc.items.wtc_history_g1, normalizeStored(JSON.parse(history)));
    assert.deepEqual(doc.items.wtc_own_g1, ["id-1", 2, null]);
    assert.deepEqual(doc.session, { wtc_display_name: "kai" });
    assert.equal(parseStoredRaw("{"), "{");
    assert.deepEqual(parseStoredRaw("  [1]"), [1]);
  });

  it("omits session when there is no nickname and does not need a group code", () => {
    const writes = { n: 0 };
    const doc = collectLocalExport({
      local: memoryStore({ wtc_history_g5: "[]" }, writes),
      session: memoryStore({}, writes),
      origin: "http://127.0.0.1",
      exportedAt: "2026-12-07T00:00:00.000Z",
    });
    assert.equal(writes.n, 0);
    assert.deepEqual(doc.items, { wtc_history_g5: [] });
    assert.equal("session" in doc, false);
    assert.equal(JSON.stringify(doc).includes("wtc_group"), false);
  });

  it("exports through a read-only snapshot and does not write the store", async () => {
    const { writes, local, session } = stores();
    let downloaded = "";
    const delivery: ExportDeliveryEnv = {
      canShare: () => false,
      download: (text, filename) => {
        assert.equal(filename, LOCAL_EXPORT_FILENAME);
        downloaded = text;
        return true;
      },
      copy: async () => true,
    };
    const result = await exportBrowserHistory({
      now: new Date("2026-12-07T03:04:05.000Z"),
      local,
      session,
      origin: "https://phone.test",
      delivery,
    });
    assert.equal(writes.n, 0);
    assert.deepEqual(result, { kind: "downloaded", copied: true });
    const parsed = JSON.parse(downloaded) as { items: { wtc_history_g1: { status: string; translation: string }[] } };
    assert.equal(parsed.items.wtc_history_g1[0]?.status, "pending");
    assert.equal(parsed.items.wtc_history_g1[0]?.translation, "你好");
    assert.equal(downloaded.includes("\n"), true);
  });

  it("shares a file without downloading, and stops when sharing is cancelled", async () => {
    const fileShare: ExportDeliveryEnv = {
      canShare: (data) => Array.isArray(data.files) && data.files.length === 1,
      share: async (data) => {
        assert.equal(data.files?.[0]?.name, LOCAL_EXPORT_FILENAME);
      },
      download: () => {
        throw new Error("download should not run");
      },
      copy: async () => {
        throw new Error("copy should not run");
      },
    };
    assert.deepEqual(await deliverLocalExport("{}", LOCAL_EXPORT_FILENAME, fileShare), { kind: "shared" });

    const cancelled: ExportDeliveryEnv = {
      ...fileShare,
      share: async () => {
        const error = new Error("abort");
        error.name = "AbortError";
        throw error;
      },
    };
    assert.deepEqual(await deliverLocalExport("{}", LOCAL_EXPORT_FILENAME, cancelled), { kind: "cancelled" });
  });

  it("copies when download is unavailable, then shares text only if both fail", async () => {
    let sharedText = "";
    const copied = await deliverLocalExport("[]", LOCAL_EXPORT_FILENAME, {
      download: () => false,
      copy: async () => true,
      share: async () => {
        throw new Error("share should not run");
      },
    });
    assert.deepEqual(copied, { kind: "copied" });

    const shared = await deliverLocalExport("{}\n", LOCAL_EXPORT_FILENAME, {
      download: () => false,
      copy: async () => false,
      share: async (data) => {
        sharedText = data.text ?? "";
      },
    });
    assert.deepEqual(shared, { kind: "shared" });
    assert.equal(sharedText, "{}\n");

    const failed = await deliverLocalExport("x", LOCAL_EXPORT_FILENAME, {
      download: () => false,
      copy: async () => false,
    });
    assert.deepEqual(failed, { kind: "failed" });
  });

  it("keeps the export module free of storage writes and normalization", () => {
    const source = readFileSync(new URL("./export-local.ts", import.meta.url), "utf8");
    assert.equal(/\b(setItem|removeItem|normalizeStored|loadMessages|resetAfterClear|clearAllChats)\b/.test(source), false);
    const chat = readFileSync(path.join(process.cwd(), "src/components/translate-chat.tsx"), "utf8");
    const uiStart = chat.indexOf('aria-labelledby="ui-lang-title"');
    const uiEnd = chat.indexOf('data-testid="ui-confirm"');
    assert.match(chat.slice(uiStart, uiEnd), /LocalExportButton/);
    assert.match(chat, /if \(holdInitialSync\) return;/);
    assert.match(chat, /exportBrowserHistory/);
  });
});

describe("translated label", () => {
  it("keeps a space between the English words", () => {
    assert.equal(translatedLabel("en", "zh", false), "Into Chinese");
    assert.equal(translatedLabel("en", "en", true), "Into English (same language as the original; both lines stay)");
    assert.equal(translatedLabel("zh", "ja", false), "译成日语");
  });
});
