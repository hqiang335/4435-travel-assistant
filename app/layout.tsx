import type { Metadata } from 'next';
export const metadata: Metadata = {
  title: '慢行 · 旅行工作台', description: '慢行旅行助手。查询真实地点、规划旅行路线，在手机与电脑上继续你的行程。',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: '慢行', statusBarStyle: 'default' },
  icons: { icon: '/favicon.svg', apple: '/icons/icon-192.png' },
};
export default function RootLayout({children}:{children:React.ReactNode}) {
  return <html lang="zh-CN"><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/><meta name="theme-color" content="#244b3c"/><meta name="mobile-web-app-capable" content="yes"/><link rel="stylesheet" href="/demo/style.css"/></head><body>{children}</body></html>;
}
