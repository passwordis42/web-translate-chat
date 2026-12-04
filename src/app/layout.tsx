import type { Metadata } from "next";
import { APP_NAME } from "@/lib/logic";
import "./globals.css";

export const metadata: Metadata = {
  title: APP_NAME,
  description: "五个预置群的翻译聊天。界面语言和聊天译文语言分开选择。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
