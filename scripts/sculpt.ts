import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { workerTx } from '../lib/db'
import { prepareAsset } from '../lib/exhibits'
import { setTimeout as sleep } from 'node:timers/promises'

async function run() {
  if (process.env.STORE_MODE !== 'local')
    throw Error('Run the reconstruction worker on a provisioned local machine.')
  if (process.argv.includes('--test-db')) process.env.DATABASE_URL += '_test'
  const python = resolve('.local/sculpt/env/bin/python')
  await access(python)
  await access('.local/sculpt/ready')
  do {
    const task = await workerTx(async (db) => {
      await db.query(
        "update reconstructions set state='failed',lease=null where state='building' and due<now() and attempts>=3",
      )
      return (
        await db.query(`with candidate as (
    select product from reconstructions where state in ('queued','building') and due<=now() order by due limit 1 for update skip locked
   ), claimed as (
    update reconstructions r set state='building',lease=gen_random_uuid(),due=now()+interval '6 minutes',attempts=attempts+1
    from candidate c where c.product=r.product returning r.id,r.lease,r.source
   ) select c.id,c.lease,m.content from claimed c join media m on m.id=c.source`)
      ).rows[0]
    })
    if (!task) {
      if (process.argv.includes('--once')) break
      await sleep(6000)
      continue
    }
    const dir = await mkdtemp(join(tmpdir(), 'hoa-sculpt-'))
    try {
      const input = join(dir, 'figure.webp'),
        output = join(dir, 'draft.glb')
      await writeFile(input, task.content, { mode: 0o600 })
      await promisify(execFile)(python, ['scripts/sculpt.py', input, output], {
        timeout: 300000,
        killSignal: 'SIGKILL',
        env: {
          NODE_ENV: 'production',
          HOME: process.env.HOME,
          PATH: process.env.PATH,
          HF_HUB_OFFLINE: '1',
        },
      })
      const bytes = await prepareAsset('glb', await readFile(output))
      const result = await workerTx((db) =>
        db.query(
          "update reconstructions set content=$3,state='review',lease=null where id=$1 and lease=$2",
          [task.id, task.lease, bytes],
        ),
      )
      console.log(result.rowCount ? '3D preview ready for review' : 'Superseded preview discarded')
    } catch (e) {
      console.error('Reconstruction failed', e instanceof Error ? e.name : 'unknown')
      await workerTx((db) =>
        db.query("update reconstructions set state='failed',lease=null where id=$1 and lease=$2", [
          task.id,
          task.lease,
        ]),
      )
      if (process.argv.includes('--once')) process.exitCode = 1
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  } while (!process.argv.includes('--once'))
}
run().catch(() => {
  console.error('Check local database and run npm run setup:3d before starting the worker.')
  process.exitCode = 1
})
