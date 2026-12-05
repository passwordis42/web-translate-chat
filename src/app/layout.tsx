import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { APP_NAME } from "@/lib/logic";
import "./globals.css";

// 站酷小薇整份一个文件，不再按 unicode-range 拆成一百多片预加载。
const hand = localFont({
  src: "../fonts/zcool-xiaowei-regular.woff2",
  weight: "400",
  style: "normal",
  display: "swap",
  variable: "--font-hand",
  adjustFontFallback: false,
});

// 小薇体没有假名。日语界面的假名落到 Klee One，只留假名、拉丁字母和标点两份。
const kana = localFont({
  src: [
    { path: "../fonts/klee-one-regular.woff2", weight: "400", style: "normal" },
    { path: "../fonts/klee-one-semibold.woff2", weight: "600", style: "normal" },
  ],
  display: "swap",
  variable: "--font-kana",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: APP_NAME,
  description: "五个预置群的翻译聊天。界面语言和聊天译文语言分开选择。",
};

// 只有浅色一套配色。“only light” 让 Android Chrome / WebView 的自动深色不去反转气泡和卡片。
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  colorScheme: "only light",
  themeColor: "#f3e2c4",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className={`${hand.variable} ${kana.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
