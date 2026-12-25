import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
export function inbox(email: string) {
  const name = createHash('sha256')
    .update(email + ':House of Anime verification')
    .digest('hex')
  return readFileSync('.local/test-mail/' + name + '.txt', 'utf8').match(/\b\d{8}\b/)![0]
}
