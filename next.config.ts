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
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; frame-src 'self' https://*.razorpay.com; connect-src 'self' https://*.razorpay.com; script-src 'self' https://checkout.razorpay.com 'unsafe-inline' " +
              (process.env.NODE_ENV === 'development' ? "'unsafe-eval'" : ''),
          },
        ],
      },
    ]
  },
}
export default config
