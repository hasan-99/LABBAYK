import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

export default function RootHtml({ children }: PropsWithChildren) {
  const { bodyAttributes, bodyNodes, headNodes, htmlAttributes } = useServerDocumentContext();

  return (
    <html {...htmlAttributes} lang="ar" dir="rtl" style={{ backgroundColor: '#0B1411' }}>
      <head>
        <meta charSet="utf-8" />
        <meta name="labbayk-built-at" content={new Date().toISOString()} />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#0B1411" />
        <meta name="apple-mobile-web-app-title" content="لبّيك" />
        <link rel="apple-touch-icon" href="/apple-touch-icon-180x180.png" />
        <link rel="icon" type="image/png" sizes="180x180" href="/apple-touch-icon-180x180.png" />
        <link rel="manifest" href="/manifest.json?v=5" />
        <ScrollViewStyleReset />
        {headNodes}
      </head>
      {/* The page is exactly as tall as the screen area the browser gives it (html, body and the root are 100%).
          A 100vh minimum made it taller than that area on iPhones, which pushed the tab bar off the bottom. */}
      <body {...bodyAttributes} style={{ margin: 0, backgroundColor: '#0B1411' }}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
