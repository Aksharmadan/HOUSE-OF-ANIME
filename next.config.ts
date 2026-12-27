import type { NextConfig } from 'next'
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), xr-spatial-tracking=(self)',
          },
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; worker-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; frame-src 'self' https://*.razorpay.com; connect-src 'self' blob: https://*.razorpay.com; script-src 'self' https://checkout.razorpay.com 'unsafe-inline' 'wasm-unsafe-eval' " +
              (process.env.NODE_ENV === 'development' ? "'unsafe-eval'" : ''),
          },
        ],
      },
    ]
  },
}
export default config
