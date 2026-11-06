import type { Metadata } from 'next';
export const metadata: Metadata = {
  title: '慢行 · 旅行工作台', description: '手机优先的旅游 Agent Demo。编辑行程、查看地图、确认调整。',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: '慢行', statusBarStyle: 'default' },
  icons: { icon: '/favicon.svg', apple: '/icons/icon-192.png' },
};
export default function RootLayout({children}:{children:React.ReactNode}) {
  return <html lang="zh-CN"><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/><meta name="theme-color" content="#244b3c"/><meta name="mobile-web-app-capable" content="yes"/><link rel="stylesheet" href="/demo/style.css"/></head><body>{children}</body></html>;
}
