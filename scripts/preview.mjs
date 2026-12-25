import { spawn } from 'node:child_process'
import { loadEnvFile } from 'node:process'
// Next dev forwards execArgv to NODE_OPTIONS, where --env-file is invalid.
loadEnvFile('.local/providers.env')
const mode = process.argv[2]
if (!['dev', 'start'].includes(mode)) throw Error('Expected dev or start')
const child = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', mode, '-H', '127.0.0.1', '-p', '3410'],
  { stdio: 'inherit' },
)
for (const name of ['SIGINT', 'SIGTERM']) process.on(name, () => child.kill(name))
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
