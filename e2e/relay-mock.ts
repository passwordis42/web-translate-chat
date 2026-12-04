import type { Route } from "@playwright/test";

export const RELAY_GLOB =
  "https://yishengstudio-001-d7d9opfc0d2452-1511649837.ap-shanghai.app.tcloudbase.com/**";

type Row = { seq: number; id: string; groupCode: string; text: string; createdAt: string; authorName: string | null };
type Translation = {
  status: "ok" | "failed";
  text: string | null;
  sourceLang: "zh" | "ja" | "en" | "unknown";
  sameLanguage: boolean;
  targetLang: string;
};

export function createRelay() {
  let seq = 0;
  const rows: Row[] = [];
  const translations = new Map<string, Translation>();
  const attempts = new Map<string, number>();

  function message(row: Row, targetLang: string | null) {
    return {
      id: row.id,
      seq: row.seq,
      text: row.text,
      createdAt: row.createdAt,
      authorName: row.authorName,
      translation: targetLang ? (translations.get(`${row.id}:${targetLang}`) ?? null) : null,
    };
  }

  async function handle(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/\/web-translate-chat/, "") || "/";
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, body: "" });
      return;
    }
    if (request.method() === "GET" && path === "/cursor") {
      const code = url.searchParams.get("groupCode");
      const max = rows.filter((row) => row.groupCode === code).reduce((highest, row) => Math.max(highest, row.seq), 0);
      await json(200, { ok: true, seq: max });
      return;
    }
    if (request.method() === "GET" && path === "/messages") {
      const code = url.searchParams.get("groupCode");
      const after = Number(url.searchParams.get("after"));
      const lang = url.searchParams.get("targetLang");
      const messages = rows
        .filter((row) => row.groupCode === code && row.seq > after)
        .map((row) => message(row, lang));
      await json(200, { ok: true, messages });
      return;
    }
    const body = request.postDataJSON() as {
      id?: string;
      groupCode?: string;
      text?: string;
      targetLang?: string;
      authorName?: string;
    };
    if (request.method() === "POST" && path === "/messages") {
      if (body.text === "DROP" && !rows.some((row) => row.id === body.id)) {
        const seen = attempts.get(`drop:${body.id}`) ?? 0;
        if (seen === 0) {
          attempts.set(`drop:${body.id}`, 1);
          await json(503, { ok: false, error: "unavailable" });
          return;
        }
      }
      const existing = rows.find((row) => row.id === body.id);
      if (existing) {
        if (existing.text !== body.text || existing.groupCode !== body.groupCode) {
          await json(409, { ok: false, error: "id_conflict" });
          return;
        }
        await json(200, { ok: true, duplicate: true, message: message(existing, null) });
        return;
      }
      seq += 1;
      const row: Row = {
        seq,
        id: String(body.id),
        groupCode: String(body.groupCode),
        text: String(body.text),
        createdAt: new Date().toISOString(),
        authorName: typeof body.authorName === "string" && body.authorName.trim() ? body.authorName.trim() : null,
      };
      rows.push(row);
      await json(200, { ok: true, duplicate: false, message: message(row, null) });
      return;
    }
    if (request.method() === "POST" && path === "/translate") {
      const row = rows.find((item) => item.id === body.id && item.groupCode === body.groupCode);
      if (!row) {
        await json(404, { ok: false, error: "not_found" });
        return;
      }
      const count = (attempts.get(row.id) ?? 0) + 1;
      attempts.set(row.id, count);
      const failed = row.text.includes("FAIL") && count === 1;
      const same = row.text.includes("SAME");
      const translation: Translation = failed
        ? { status: "failed", text: null, sourceLang: "unknown", sameLanguage: false, targetLang: String(body.targetLang) }
        : same
          ? { status: "ok", text: row.text, sourceLang: "zh", sameLanguage: true, targetLang: String(body.targetLang) }
          : { status: "ok", text: "译好了", sourceLang: "en", sameLanguage: false, targetLang: String(body.targetLang) };
      translations.set(`${row.id}:${body.targetLang}`, translation);
      await json(200, { ok: true, message: { ...message(row, null), translation } });
      return;
    }
    await json(404, { ok: false, error: "not_found" });
  }

  return { handle, rows };
}
