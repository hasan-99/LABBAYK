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
        <link rel="apple-touch-startup-image" media="(device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" href="/launch/440-956-3.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 402px) and (device-height: 874px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" href="/launch/402-874-3.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" href="/launch/430-932-3.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" href="/launch/393-852-3.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" href="/launch/390-844-3.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" href="/launch/428-926-3.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" href="/launch/375-812-3.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)" href="/launch/414-896-2.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" href="/launch/414-896-3.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)" href="/launch/375-667-2.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 320px) and (device-height: 568px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)" href="/launch/320-568-2.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 414px) and (device-height: 736px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" href="/launch/414-736-3.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 420px) and (device-height: 912px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" href="/launch/420-912-3.png" />
        <meta name="theme-color" content="#0B1411" />
        <meta name="apple-mobile-web-app-title" content="لبّيك" />
        <link rel="apple-touch-icon" href="/apple-touch-icon-180x180.png" />
        <link rel="icon" type="image/png" sizes="180x180" href="/apple-touch-icon-180x180.png" />
        <link rel="manifest" href="/manifest.json?v=5" />
        <ScrollViewStyleReset />
        <style>{'@keyframes reveal-page{to{visibility:hidden}}#web-launch{animation:reveal-page 0s 8s forwards}'}</style>
        {headNodes}
      </head>
      {/* The page is exactly as tall as the screen area the browser gives it (html, body and the root are 100%).
          A 100vh minimum made it taller than that area on iPhones, which pushed the tab bar off the bottom. */}
      <body {...bodyAttributes} style={{ margin: 0, backgroundColor: '#0B1411' }}>
        <div id="web-launch" aria-hidden="true" style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', backgroundColor: '#0B1411', pointerEvents: 'none', zIndex: 10000 }}>
          <img alt="" src="/icon-192.png" width="100" height="100" style={{ borderRadius: 22 }} />
        </div>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
