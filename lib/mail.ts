import { mkdir, writeFile } from 'node:fs/promises'
import { digest, local, Problem } from './db'
import { required, send } from './transport'
export async function mail(to: string, subject: string, text: string, key: string) {
  local()
  if ((process.env.MAIL_PROVIDER || 'local') === 'local') {
    const folder = process.env.DATABASE_URL?.endsWith('_test') ? '.local/test-mail' : '.local/mail'
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await writeFile(folder + '/' + digest(to + ':' + subject) + '.txt', subject + '\n' + text, {
      mode: 0o600,
    })
    return
  }
  if (process.env.MAIL_PROVIDER !== 'resend_test' || to !== required('MAIL_TEST_RECIPIENT'))
    throw new Problem('Test email delivery is restricted.', 503)
  await send(
    'https://api.resend.com/emails',
    { Authorization: 'Bearer ' + required('RESEND_API_KEY'), 'Idempotency-Key': key },
    { from: required('MAIL_FROM'), to: [to], subject, text },
  )
}
