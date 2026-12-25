// One-time split of the original development env. Never source merchant inputs as shell.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, chmodSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { parseEnv } from 'node:util'
import { Secret } from 'otpauth'
mkdirSync('.local', { recursive: true, mode: 0o700 })
chmodSync('.local', 0o700)
const file = '.env.local',
  provision = '.local/provision.env',
  providers = '.local/providers.env'
const old = existsSync(file) ? readFileSync(file, 'utf8') : ''
const data = parseEnv(old)
if (old && data.STORE_MODE !== 'local') throw Error('Requires local workspace')
const random = () => randomBytes(32).toString('hex')
if (!existsSync(provision)) {
  if (old && (!data.DB_ROOT || !data.OWNER_PASSWORD))
    throw Error('Restore the local provisioning file before continuing.')
  writeFileSync(
    provision,
    'DB_ROOT=' +
      (data.DB_ROOT || random()) +
      '\nOWNER_EMAIL=' +
      (data.OWNER_EMAIL || 'owner@example.test') +
      '\nOWNER_PASSWORD=' +
      (data.OWNER_PASSWORD || random()) +
      '\n',
    { mode: 0o600, flag: 'wx' },
  )
}
if (!existsSync(providers))
  writeFileSync(providers, readFileSync('providers.example'), { mode: 0o600, flag: 'wx' })
chmodSync(provision, 0o600)
chmodSync(providers, 0o600)
const config = readFileSync(providers, 'utf8')
const settings = parseEnv(config)
let next = config
for (const key of ['RAZORPAY_WEBHOOK_SECRET', 'SHIPROCKET_WEBHOOK_TOKEN']) {
  if (!settings[key])
    next = next.replace(
      new RegExp('^' + key + '=[ \t]*$', 'm'),
      key + '=' + randomBytes(20).toString('hex'),
    )
}
if (next !== config) {
  writeFileSync(providers + '.tmp', next, { mode: 0o600 })
  renameSync(providers + '.tmp', providers)
}
if (!existsSync('.local/test.env'))
  writeFileSync(
    '.local/test.env',
    'OWNER_TOTP_SECRET=' +
      new Secret({ size: 20 }).base32 +
      '\nOWNER_PASSWORD=' +
      random() +
      '\nSANDBOX_SECRET=' +
      random() +
      '\n',
    { mode: 0o600, flag: 'wx' },
  )
if (!data.JOBS_PASSWORD || !data.OWNER_TOTP_SECRET || data.DB_ROOT || data.OWNER_PASSWORD) {
  const saved = parseEnv(readFileSync(provision, 'utf8'))
  if (
    (data.DB_ROOT && saved.DB_ROOT !== data.DB_ROOT) ||
    (data.OWNER_PASSWORD && saved.OWNER_PASSWORD !== data.OWNER_PASSWORD)
  )
    throw Error('Provisioning mismatch')
  let runtime = old
    ? old
        .split('\n')
        .filter((line) => !/^\s*(DB_ROOT|OWNER_EMAIL|OWNER_PASSWORD)=/.test(line))
        .join('\n')
    : 'STORE_MODE=local\nSTORE_ORIGIN=http://127.0.0.1:3410\nDATABASE_URL=postgres://hoa:' +
      random() +
      '@127.0.0.1:55473/hoa\nSANDBOX_SECRET=' +
      random() +
      '\n'
  if (!data.JOBS_PASSWORD) runtime += '\nJOBS_PASSWORD=' + random() + '\n'
  if (!data.OWNER_TOTP_SECRET)
    runtime += '\nOWNER_TOTP_SECRET=' + new Secret({ size: 20 }).base32 + '\n'
  writeFileSync(file + '.next', runtime, { mode: 0o600 })
  renameSync(file + '.next', file)
}
