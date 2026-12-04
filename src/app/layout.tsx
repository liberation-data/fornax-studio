import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import '@liberation-data/desk/desk.css'
import '../studio/theme.css'
import '../studio/studio.css'
import { THEME_SCRIPT } from '../studio/theme'
import { STUDIO_NAME } from '../studio/aboutText'

export const metadata: Metadata = {
  description: 'Try models with Fornax: chat, images, songs, video and vision, on your GPU, in one JVM.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The script sets the theme before the first paint, so React finds attributes on <html> that it didn't put there.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Not metadata's title, which Next puts back after the desk has set its own. */}
        <script dangerouslySetInnerHTML={{ __html: `${THEME_SCRIPT};document.title=${JSON.stringify(STUDIO_NAME)}` }} />
      </head>
      <body>{children}</body>
    </html>
  )
}
