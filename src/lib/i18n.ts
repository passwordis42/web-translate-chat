import { APP_NAMES, type Lang } from "./logic";

export const OPTION_LABEL: Record<Lang, string> = {
  zh: "中文",
  ja: "日本語",
  en: "English",
};

/** 选项第二行：用当前界面语言解释这个选项。和按钮主文案相同时不显示。 */
const GLOSS: Record<Lang, Record<Lang, string>> = {
  zh: { zh: "中文", ja: "日语", en: "英语" },
  ja: { zh: "中国語", ja: "日本語", en: "英語" },
  en: { zh: "Chinese", ja: "Japanese", en: "English" },
};

export function optionSubtitle(ui: Lang, option: Lang): string {
  const gloss = GLOSS[ui][option];
  return gloss === OPTION_LABEL[option] ? "" : gloss;
}

export const GROUP_NAMES: Record<Lang, readonly [string, string, string, string, string]> = {
  zh: ["群组一", "群组二", "群组三", "群组四", "群组五"],
  ja: ["グループ一", "グループ二", "グループ三", "グループ四", "グループ五"],
  en: ["Group One", "Group Two", "Group Three", "Group Four", "Group Five"],
};

export type Copy = {
  appName: string;
  uiLangPrefix: string;
  pickTitle: string;
  pickLead: string;
  preset: string;
  needsCode: string;
  historyFoot: string;
  back: string;
  leave: string;
  enterTitle: string;
  codeLead: string;
  codeLabel: string;
  remember: string;
  enterGroup: string;
  cookieNote: string;
  codeWrong: string;
  codeShort: string;
  digit0: string;
  digit1: string;
  digit2: string;
  adminTitle: string;
  adminLead: string;
  adminClear: string;
  adminClearing: string;
  adminDone: string;
  adminFailed: string;
  adminUnsupported: string;
  adminConfirmTitle: string;
  adminConfirmBody: string;
  adminConfirmYes: string;
  cancel: string;
  uiHint: string;
  confirm: string;
  trKicker: string;
  trTitle: string;
  trLead: string;
  trHint: string;
  members: string;
  /** 手机顶栏收起时的短标签，后面跟人数。展开后的浮层标题仍用 members。 */
  membersShort: string;
  joinedNote: (name: string) => string;
  trLangLabel: string;
  change: string;
  today: string;
  me: string;
  original: string;
  translated: string;
  sameExtra: string;
  failTitle: string;
  failBody: string;
  retry: string;
  sending: string;
  sent: string;
  sendFailed: string;
  sendRetry: string;
  other: string;
  pending: string;
  placeholder: string;
  send: string;
  typingOnly: string;
  emojiTitle: string;
  emojiClose: string;
  emojiNote: string;
  emojiOpen: string;
  emojiMore: string;
  reactionsLabel: string;
  reactionAdd: string;
  localOnly: string;
  emptyTitle: string;
  emptyBody: string;
  nameTitle: string;
  nameLead: string;
  nameLabel: string;
  namePlaceholder: string;
  nameEmpty: string;
  resetName: string;
  homeHint: string;
};

const zh: Copy = {
  appName: APP_NAMES.zh,
  uiLangPrefix: "界面语言：",
  pickTitle: "选一个群进去聊天",
  pickLead: "每个群有一个群组码，知道码就能进。群已预先放好，不能自己新建。",
  preset: "预置群，需群组码",
  needsCode: "需群组码",
  historyFoot: "聊天记录只存在这台设备的浏览器里，换手机可能看不到。",
  back: "返回群组列表",
  leave: "退出",
  enterTitle: "进入",
  codeLead: "输入这个群的两位数群组码。码由发起人告诉你，网页不会显示。",
  codeLabel: "群组码（两位数字）",
  remember: "在这台设备记住这个码，下次直接回到这个群",
  enterGroup: "进入群组",
  cookieNote: "不需要注册或登录。码只记在你自己的浏览器 cookie 里，不存在服务器上。",
  codeWrong: "群组码不对，进不去。请再试一次。",
  codeShort: "请输入两位数字。",
  digit0: "群组码第一位",
  digit1: "群组码第二位",
  digit2: "管理码第三位",
  adminTitle: "管理",
  adminLead: "这里只能做一件事：清空五个群的全部聊天记录。",
  adminClear: "清空所有聊天记录",
  adminClearing: "正在清空…",
  adminDone: "已清空。五个群的消息、进群提示和成员都删掉了，大家的浏览器下次刷新消息时会清掉本地记录。",
  adminFailed: "清空失败，记录没有删。请稍后再试。",
  adminUnsupported: "清空失败：云函数还没有清空功能，记录没有删。",
  adminConfirmTitle: "真的要清空吗？",
  adminConfirmBody: "五个群的所有消息、译文、进群提示和成员都会删掉，每个人浏览器里的记录也会跟着清掉。删了找不回来。",
  adminConfirmYes: "确定清空",
  cancel: "取消",
  uiHint: "这里只改网页上的按钮和提示，不改聊天译文。进群后再选译文语言。",
  confirm: "确定",
  trKicker: "聊天译文语言",
  trTitle: "把别人的消息译成哪种语言",
  trLead: "原文仍显示在上面，进群后可随时在顶部改。",
  trHint: "这里不改网页界面语言。",
  members: "群成员",
  membersShort: "成员",
  joinedNote: (name) => `${name} 进入了这个聊天`,
  trLangLabel: "译文语言",
  change: "改",
  today: "今天",
  me: "我",
  original: "原文",
  translated: "译成",
  sameExtra: "（与原文同语言，仍保留两栏）",
  failTitle: "译文失败",
  failBody: "这条没能译出来，原文保留在上方，不是已译好。",
  retry: "重试",
  sending: "发送中",
  sent: "已发送",
  sendFailed: "没发出去。原文还在，可再试。",
  sendRetry: "重试发送",
  other: "群里的人",
  pending: "正在翻译…",
  placeholder: "打字发消息，按回车发送",
  send: "发送",
  typingOnly: "只支持打字。空白内容不会发出。表情可点左侧插入。",
  emojiTitle: "表情",
  emojiClose: "关闭",
  emojiNote: "常用表情 · 表情本身不翻译",
  emojiOpen: "打开表情面板",
  emojiMore: "更多",
  reactionsLabel: "反应",
  reactionAdd: "添加反应",
  localOnly: "记录只留在本浏览器",
  emptyTitle: "这个群还没有消息",
  emptyBody: "发第一条吧。别人的消息会显示原文，下面是你选的译文。记录只留在这台设备的浏览器里。",
  nameTitle: "先设定你的名字",
  nameLead: "别人看到你的消息时会显示这个名字，才知道是谁在说话。五个群都用这个名字，关掉网页后要重新填。",
  nameLabel: "显示名称",
  namePlaceholder: "例如七U",
  nameEmpty: "请先填一个名字。",
  resetName: "重新设定昵称",
  homeHint: "回到选群页",
};

const ja: Copy = {
  appName: APP_NAMES.ja,
  uiLangPrefix: "表示言語：",
  pickTitle: "入るグループを選ぶ",
  pickLead: "グループごとにコードがあります。コードが分かれば入れます。グループは先に用意してあり、自分では作れません。",
  preset: "用意されたグループ。コードが必要",
  needsCode: "コードが必要",
  historyFoot: "チャット記録はこのブラウザの中だけです。別のスマホでは見えないことがあります。",
  back: "グループ一覧へ戻る",
  leave: "退出する",
  enterTitle: "入る：",
  codeLead: "このグループの二桁のコードを入力します。コードは案内した人から聞いてください。ページには出ません。",
  codeLabel: "グループコード（数字二桁）",
  remember: "この端末にコードを覚えさせ、次はすぐにこのグループへ戻る",
  enterGroup: "グループに入る",
  cookieNote: "登録やログインは要りません。コードは自分のブラウザの cookie にだけ残り、サーバーにはありません。",
  codeWrong: "グループコードが違うので入れません。もう一度入力してください。",
  codeShort: "数字を二桁入力してください。",
  digit0: "コードの一桁目",
  digit1: "コードの二桁目",
  digit2: "管理コードの三桁目",
  adminTitle: "管理",
  adminLead: "ここでできるのは、五つのグループのチャット履歴をすべて消すことだけです。",
  adminClear: "チャット履歴をすべて消す",
  adminClearing: "消しています…",
  adminDone: "消しました。五つのグループのメッセージ、入室のお知らせ、メンバーを削除しました。みんなのブラウザも次の受信で手元の履歴を消します。",
  adminFailed: "消せませんでした。履歴は残っています。しばらくしてからもう一度試してください。",
  adminUnsupported: "消せませんでした。クラウド関数にまだ消去の機能がありません。履歴は残っています。",
  adminConfirmTitle: "本当にすべて消しますか？",
  adminConfirmBody: "五つのグループのメッセージ、訳文、入室のお知らせ、メンバーをすべて削除します。みんなのブラウザの履歴も消えます。元に戻せません。",
  adminConfirmYes: "すべて消す",
  cancel: "やめる",
  uiHint: "ここで変わるのはページ上のボタンと案内だけです。チャットの原文と訳文は変わりません。グループに入ってから訳文の言語を選びます。",
  confirm: "確定",
  trKicker: "チャットの訳文言語",
  trTitle: "相手のメッセージをどの言語に訳しますか",
  trLead: "原文は上に残ります。入ったあと、上の欄からいつでも変えられます。",
  trHint: "ここではページの表示言語は変わりません。",
  members: "メンバー",
  membersShort: "メンバー",
  joinedNote: (name) => `${name} さんがこのチャットに入りました`,
  trLangLabel: "訳文の言語",
  change: "変更",
  today: "今日",
  me: "自分",
  original: "原文",
  translated: "訳文",
  sameExtra: "（原文と同じ言語。二段とも残します）",
  failTitle: "訳文に失敗",
  failBody: "このメッセージは訳せませんでした。原文は上に残しています。訳せたわけではありません。",
  retry: "再試行",
  sending: "送信中",
  sent: "送信済み",
  sendFailed: "送信できませんでした。原文は残しています。",
  sendRetry: "再送信",
  other: "グループの人",
  pending: "翻訳しています…",
  placeholder: "メッセージを入力。Enter で送信",
  send: "送信",
  typingOnly: "空のメッセージは送れません。左のボタンで絵文字を挿入。",
  emojiTitle: "絵文字",
  emojiClose: "閉じる",
  emojiNote: "よく使う絵文字 · 絵文字は翻訳しません",
  emojiOpen: "絵文字パネルを開く",
  emojiMore: "もっと",
  reactionsLabel: "リアクション",
  reactionAdd: "リアクションを追加",
  localOnly: "記録はこのブラウザだけ",
  emptyTitle: "このグループにはまだメッセージがありません",
  emptyBody: "最初の一言を送ってください。相手のメッセージは原文が上、選んだ訳文が下です。記録はこのブラウザだけに残ります。",
  nameTitle: "先に名前を決める",
  nameLead: "相手には、メッセージの上にこの名前が表示されます。五つのグループで同じ名前を使い、ページを閉じたら入力し直します。",
  nameLabel: "表示名",
  namePlaceholder: "たとえば七U",
  nameEmpty: "先に名前を入力してください。",
  resetName: "ニックネームを再設定",
  homeHint: "グループ選択に戻る",
};

const en: Copy = {
  appName: APP_NAMES.en,
  uiLangPrefix: "Interface language: ",
  pickTitle: "Choose a group to enter",
  pickLead: "Each group has a code. If you know the code, you can enter. The groups are already set up. You cannot create one.",
  preset: "Preset group, code required",
  needsCode: "Code required",
  historyFoot: "Chat history stays in this browser on this device. Another phone may not see it.",
  back: "Back to groups",
  leave: "Leave",
  enterTitle: "Enter",
  codeLead: "Enter this group's two-digit code. Someone shares the code with you. This page does not show it.",
  codeLabel: "Group code (two digits)",
  remember: "Remember this code on this device and return straight to this group next time",
  enterGroup: "Enter group",
  cookieNote: "No sign-up or login. The code stays in a cookie in your own browser. It is not stored on a server.",
  codeWrong: "That code is wrong, so you cannot enter. Try again.",
  codeShort: "Enter two digits.",
  digit0: "First digit",
  digit1: "Second digit",
  digit2: "Third digit of the admin code",
  adminTitle: "Admin",
  adminLead: "There is one thing you can do here: clear the chat history of all five groups.",
  adminClear: "Clear all chat history",
  adminClearing: "Clearing…",
  adminDone: "Cleared. Messages, join notices and members in all five groups are gone. Everyone's browser clears its local history on its next check.",
  adminFailed: "Could not clear. Nothing was deleted. Try again later.",
  adminUnsupported: "Could not clear: the cloud function cannot clear yet. Nothing was deleted.",
  adminConfirmTitle: "Clear everything?",
  adminConfirmBody: "This deletes every message, translation, join notice and member in all five groups, and everyone's browser clears its copy too. It cannot be undone.",
  adminConfirmYes: "Clear everything",
  cancel: "Cancel",
  uiHint: "This only changes buttons and prompts on the page. It does not change chat wording. Choose the translation language after you enter a group.",
  confirm: "OK",
  trKicker: "Chat translation language",
  trTitle: "Which language should messages be translated into?",
  trLead: "The original stays on top. After you enter, you can change this from the top of the chat.",
  trHint: "This does not change the interface language.",
  members: "Members",
  membersShort: "Members",
  joinedNote: (name) => `${name} joined this chat`,
  trLangLabel: "Translation",
  change: "Change",
  today: "Today",
  me: "Me",
  original: "Original",
  translated: "Into",
  sameExtra: "(same language as the original; both lines stay)",
  failTitle: "Translation failed",
  failBody: "This line could not be translated. The original is kept above. It is not a finished translation.",
  retry: "Retry",
  sending: "Sending",
  sent: "Sent",
  sendFailed: "Not sent. The original is still here.",
  sendRetry: "Retry send",
  other: "Someone in the group",
  pending: "Translating…",
  placeholder: "Type a message, press Enter to send",
  send: "Send",
  typingOnly: "Typing only. Blank messages are not sent. Tap left to insert emoji.",
  emojiTitle: "Emoji",
  emojiClose: "Close",
  emojiNote: "Common emoji · emoji are not translated",
  emojiOpen: "Open emoji picker",
  emojiMore: "More",
  reactionsLabel: "Reactions",
  reactionAdd: "Add reaction",
  localOnly: "History stays in this browser",
  emptyTitle: "This group has no messages yet",
  emptyBody: "Send the first one. Other people's messages show the original on top and your chosen translation below. History stays in this browser.",
  nameTitle: "Choose your name first",
  nameLead: "Other people see this name on your messages, so they know who is speaking. It is used in all five groups. Close the page and you enter it again.",
  nameLabel: "Display name",
  namePlaceholder: "For example, 七U",
  nameEmpty: "Enter a name first.",
  resetName: "Reset nickname",
  homeHint: "Back to the group list",
};

export const COPY: Record<Lang, Copy> = { zh, ja, en };

/** 日文没有空格，窄屏换行会把词拆开。这些短语各自不断开，只在短语之间换行；拼起来必须等于原文案。 */
export const JA_PHRASES: Partial<Record<keyof Copy, readonly string[]>> = {
  back: ["グループ一覧", "へ戻る"],
  leave: ["退出する"],
  typingOnly: ["空のメッセージは送れません。", "左のボタンで", "絵文字を挿入。"],
};

const EMOJI_NAME: Record<Lang, Record<string, string>> = {
  zh: {
    "😀": "开心",
    "😂": "大笑",
    "🥰": "喜爱",
    "😍": "花痴",
    "😊": "微笑",
    "🤔": "思考",
    "😅": "苦笑",
    "😢": "难过",
    "😮": "惊讶",
    "👍": "赞同",
    "👎": "不赞同",
    "👏": "鼓掌",
    "🙏": "拜托",
    "❤️": "爱心",
    "💕": "双心",
    "🎉": "庆祝",
    "✨": "闪闪",
    "🔥": "厉害",
    "👋": "打招呼",
    "🌸": "小花",
  },
  ja: {
    "😀": "笑顔",
    "😂": "大笑い",
    "🥰": "大好き",
    "😍": "ハート目",
    "😊": "微笑み",
    "🤔": "考え中",
    "😅": "苦笑い",
    "😢": "悲しい",
    "😮": "驚き",
    "👍": "いいね",
    "👎": "よくない",
    "👏": "拍手",
    "🙏": "お願い",
    "❤️": "ハート",
    "💕": "二つのハート",
    "🎉": "お祝い",
    "✨": "きらきら",
    "🔥": "炎",
    "👋": "手を振る",
    "🌸": "桜",
  },
  en: {
    "😀": "Grinning face",
    "😂": "Face with tears of joy",
    "🥰": "Smiling face with hearts",
    "😍": "Smiling face with heart-eyes",
    "😊": "Smiling face",
    "🤔": "Thinking face",
    "😅": "Grinning face with sweat",
    "😢": "Crying face",
    "😮": "Face with open mouth",
    "👍": "Thumbs up",
    "👎": "Thumbs down",
    "👏": "Clapping hands",
    "🙏": "Folded hands",
    "❤️": "Red heart",
    "💕": "Two hearts",
    "🎉": "Party popper",
    "✨": "Sparkles",
    "🔥": "Fire",
    "👋": "Waving hand",
    "🌸": "Cherry blossom",
  },
};

export function emojiName(ui: Lang, emoji: string): string {
  return EMOJI_NAME[ui][emoji] ?? emoji;
}

/** 芯片读成「表情名，人数，是否已反应」。选中不只靠颜色。 */
export function reactionLabel(ui: Lang, emoji: string, count: number, me: boolean): string {
  const name = emojiName(ui, emoji);
  if (ui === "zh") return me ? `${name}，${count} 人，你已反应` : `${name}，${count} 人`;
  if (ui === "ja") return me ? `${name}、${count}件、自分が反応済み` : `${name}、${count}件`;
  return me ? `${name}, ${count}, you reacted` : `${name}, ${count}`;
}

export function phrasesFor(ui: Lang, key: keyof Copy): readonly string[] | null {
  if (ui !== "ja") return null;
  const phrases = JA_PHRASES[key];
  return phrases && phrases.join("") === COPY.ja[key] ? phrases : null;
}

export function targetName(ui: Lang, target: Lang): string {
  return GLOSS[ui][target];
}

export function translatedLabel(ui: Lang, target: Lang, sameLanguage: boolean): string {
  const name = targetName(ui, target);
  const copy = COPY[ui];
  if (ui === "ja") {
    return sameLanguage ? `${name}に訳${copy.sameExtra}` : `${name}に訳`;
  }
  const label = ui === "en" ? `${copy.translated} ${name}` : `${copy.translated}${name}`;
  return sameLanguage ? `${label}${ui === "en" ? " " : ""}${copy.sameExtra}` : label;
}
