import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "重叙日 · REMAINS｜手势觉醒仪式",
  description: "以骨为引，以手为媒。通过实时手部骨骼追踪，完成重叙之日的神兽觉醒仪式。",
  applicationName: "重叙日 · REMAINS",
  keywords: ["重叙日", "REMAINS", "手势交互", "神兽觉醒", "沉浸式仪式"],
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
