import type { Metadata, Viewport } from "next";
import { Klee_One, ZCOOL_XiaoWei } from "next/font/google";
import { APP_NAME } from "@/lib/logic";
import "./globals.css";

const hand = ZCOOL_XiaoWei({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  variable: "--font-hand",
});

// 小薇体没有假名。日语界面的假名落到这套手写体上。
const kana = Klee_One({
  weight: ["400", "600"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-kana",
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
