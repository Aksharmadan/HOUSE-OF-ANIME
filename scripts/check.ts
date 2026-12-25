import { gateway } from '../lib/razorpay'
import { shippingMode, parcel } from '../lib/shiprocket'
import { local, pool } from '../lib/db'
import { required } from '../lib/transport'
import { health } from '../lib/worker'
async function main() {
  local()
  const checks: Record<string, () => unknown> = {
    'Runtime secrets separated': () => !process.env.DB_ROOT && !process.env.OWNER_PASSWORD,
    'Owner authenticator': () => /^[A-Z2-7]{32,}$/.test(required('OWNER_TOTP_SECRET')),
    'Razorpay test configuration': () => gateway() === 'razorpay_test',
    'Shiprocket read-only configuration': () =>
      shippingMode() === 'shiprocket_readonly' &&
      parcel() &&
      required('SHIPROCKET_API_EMAIL') &&
      required('SHIPROCKET_API_PASSWORD') &&
      required('SHIPROCKET_WEBHOOK_TOKEN', 20),
    'Restricted test email': () =>
      process.env.MAIL_PROVIDER === 'resend_test' &&
      required('RESEND_API_KEY') &&
      required('MAIL_FROM') &&
      required('MAIL_TEST_RECIPIENT'),
  }
  for (const [name, fn] of Object.entries(checks)) {
    let ready = false
    try {
      ready = !!fn()
    } catch {}
    console.log(ready ? 'Configured' : 'Missing or disabled', name)
    if (!ready) process.exitCode = 1
  }
  const status = await health()
  console.log('Local operations', status)
  if (Object.values(status).some(Boolean)) process.exitCode = 1
  console.log('Configuration only. Real payments and bookings are disabled.')
}
main()
  .catch(() => {
    console.error('Runtime or database unavailable')
    process.exitCode = 1
  })
  .finally(() => pool.end())
