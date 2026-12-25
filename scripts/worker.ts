import { setTimeout as wait } from 'node:timers/promises'
import { pool } from '../lib/db'
import { tick, health } from '../lib/worker'
async function run() {
  const once = process.argv.includes('--once')
  do {
    try {
      const work = await tick()
      const status = await health()
      if (once || work.jobs || work.released || Object.values(status).some(Boolean))
        console.log(JSON.stringify({ event: 'worker', ...work, ...status }))
      if (once && Object.values(status).some(Boolean)) process.exitCode = 1
    } catch {
      console.error('Worker failed. Check database connectivity and job state.')
      if (once) process.exitCode = 1
    }
    if (!once) await wait(15000)
  } while (!once)
}
run().finally(() => pool.end())
