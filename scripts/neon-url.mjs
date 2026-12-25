import { createHmac } from 'node:crypto'

const [role, output] = process.argv.slice(2)
let url
try {
  url = new URL(process.env.NEON_DATABASE_URL ?? '')
} catch {
  throw Error('Set NEON_DATABASE_URL to a direct Neon connection string.')
}
if (
  !['postgres:', 'postgresql:'].includes(url.protocol) ||
  !/^ep-[a-z0-9-]+\.[a-z0-9.-]*neon\.tech$/.test(url.hostname) ||
  url.hostname.split('.')[0].endsWith('-pooler') ||
  !url.password ||
  !/^\/[^/]+$/.test(url.pathname) ||
  !['hoa', 'hoa_jobs'].includes(role) ||
  !['url', 'password'].includes(output)
) {
  throw Error('Use an unpooled Neon connection string for a dedicated demo project.')
}
// Keep role credentials stable across cold starts and overlapping deployments.
const password = createHmac('sha256', decodeURIComponent(url.password))
  .update('house-of-anime-demo/' + role)
  .digest('hex')
if (output === 'password') {
  process.stdout.write(password)
  process.exit(0)
}
url.username = role
url.password = password
url.search = '?sslmode=verify-full'
process.stdout.write(url.href)
