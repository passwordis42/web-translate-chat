/**
 * 临时只读导出：把这台浏览器里属于本应用的本地记录做成一个文件。
 * 只读 getItem。不整理、不迁移已存译文，也不写回本地记录。
 */

export const LOCAL_EXPORT_FILENAME = "web-translate-chat-browser.json";
export const LOCAL_KEY_PREFIX = "wtc_";
/** 昵称只在这个标签页的 sessionStorage 里，可选带上。群组码 cookie 不导出。 */
export const SESSION_EXPORT_KEYS = ["wtc_display_name"] as const;

export type RawStore = {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
};

export type LocalExportDocument = {
  exportedAt: string;
  origin: string;
  items: Record<string, unknown>;
  session?: Record<string, unknown>;
};

export type ExportDelivery =
  | { kind: "shared" }
  | { kind: "cancelled" }
  | { kind: "downloaded"; copied: boolean }
  | { kind: "copied" }
  | { kind: "failed" };

export type ExportDeliveryEnv = {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
  download: (text: string, filename: string) => boolean;
  copy: (text: string) => Promise<boolean>;
};

/**
 * 聊天记录这类 JSON 数组/对象解析后便于阅读。
 * 解析结果原样放进文件，不改字段。不是 JSON 对象或数组的值（语言码、接收位置）保持原文字符串。
 */
export function parseStoredRaw(raw: string): unknown {
  const trimmed = raw.trimStart();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function readItem(store: RawStore, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

export function collectLocalExport(input: {
  local: RawStore;
  session?: RawStore | null;
  origin: string;
  exportedAt: string;
}): LocalExportDocument {
  const items: Record<string, unknown> = {};
  for (let index = 0; index < input.local.length; index += 1) {
    const key = input.local.key(index);
    if (!key || !key.startsWith(LOCAL_KEY_PREFIX)) continue;
    const raw = readItem(input.local, key);
    if (raw == null) continue;
    items[key] = parseStoredRaw(raw);
  }
  const doc: LocalExportDocument = {
    exportedAt: input.exportedAt,
    origin: input.origin,
    items,
  };
  if (!input.session) return doc;
  const session: Record<string, unknown> = {};
  for (const key of SESSION_EXPORT_KEYS) {
    const raw = readItem(input.session, key);
    if (raw == null) continue;
    session[key] = parseStoredRaw(raw);
  }
  if (Object.keys(session).length > 0) doc.session = session;
  return doc;
}

export function serializeLocalExport(doc: LocalExportDocument): string {
  return JSON.stringify(doc, null, 2);
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function canShareFile(env: ExportDeliveryEnv, file: File): boolean {
  if (!env.share || !env.canShare) return false;
  try {
    return env.canShare({ files: [file], title: file.name });
  } catch {
    return false;
  }
}

/**
 * 手机优先分享文件；分享不了就下载，并尽量复制一份，方便应用内浏览器粘贴保存。
 * 用户取消分享就停，不再额外下载。
 */
export async function deliverLocalExport(
  text: string,
  filename: string,
  env: ExportDeliveryEnv,
): Promise<ExportDelivery> {
  if (env.share && typeof File !== "undefined") {
    const file = new File([text], filename, { type: "application/json" });
    if (canShareFile(env, file)) {
      try {
        await env.share({ files: [file], title: filename });
        return { kind: "shared" };
      } catch (error) {
        if (isAbort(error)) return { kind: "cancelled" };
      }
    }
  }

  let downloaded = false;
  try {
    downloaded = env.download(text, filename);
  } catch {
    downloaded = false;
  }
  let copied = false;
  try {
    copied = await env.copy(text);
  } catch {
    copied = false;
  }
  if (downloaded) return { kind: "downloaded", copied };
  if (copied) return { kind: "copied" };

  if (env.share) {
    try {
      await env.share({ title: filename, text });
      return { kind: "shared" };
    } catch (error) {
      if (isAbort(error)) return { kind: "cancelled" };
    }
  }
  return { kind: "failed" };
}

export function downloadTextFile(text: string, filename: string): boolean {
  if (typeof document === "undefined") return false;
  try {
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch {
    return false;
  }
}

function browserDelivery(): ExportDeliveryEnv {
  const nav = navigator;
  return {
    share: typeof nav.share === "function" ? (data) => nav.share(data) : undefined,
    canShare: typeof nav.canShare === "function" ? (data) => nav.canShare!(data) : undefined,
    download: downloadTextFile,
    copy: async (text) => {
      try {
        if (!nav.clipboard?.writeText) return false;
        await nav.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },
  };
}

function readSessionStore(): RawStore | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

/** 从当前页面的本地存储做一次只读导出并交给分享 / 下载 / 复制。 */
export async function exportBrowserHistory(options?: {
  now?: Date;
  local?: RawStore;
  session?: RawStore | null;
  origin?: string;
  delivery?: ExportDeliveryEnv;
}): Promise<ExportDelivery> {
  const doc = collectLocalExport({
    local: options?.local ?? localStorage,
    session: options?.session === undefined ? readSessionStore() : options.session,
    origin: options?.origin ?? location.origin,
    exportedAt: (options?.now ?? new Date()).toISOString(),
  });
  return deliverLocalExport(
    serializeLocalExport(doc),
    LOCAL_EXPORT_FILENAME,
    options?.delivery ?? browserDelivery(),
  );
}
