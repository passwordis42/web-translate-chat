import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "网页翻译聊天",
  description: "五个预置群的网页翻译聊天。界面语言和聊天译文语言分开选择。",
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
