import localFont from 'next/font/local'
import './design.css'
const title = localFont({
  src: '../node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2',
  variable: '--title',
})
const sans = localFont({
  src: '../node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  variable: '--sans',
})
const barlow = localFont({
  src: '../node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-normal.woff2',
  variable: '--word',
})
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={[title.variable, sans.variable, barlow.variable].join(' ')}>
      <body>{children}</body>
    </html>
  )
}
