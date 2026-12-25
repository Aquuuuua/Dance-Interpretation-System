import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { ensureMotionBackend } from './ensure-motion-backend.mjs'

let backend, frontend
const stop = () => { frontend?.kill(); backend?.kill() }
process.once('exit', stop)
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

try {
  backend = await ensureMotionBackend()
  frontend = spawn(process.execPath, [fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)), ...process.argv.slice(2)], {
    cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: 'inherit', windowsHide: true,
  })
  frontend.once('error', error => { console.error(error.message); backend?.kill(); process.exitCode = 1 })
  frontend.once('exit', code => { backend?.kill(); process.exitCode = code || 0 })
} catch (error) {
  console.error('[motion] ' + error.message)
  stop()
  process.exitCode = 1
}
