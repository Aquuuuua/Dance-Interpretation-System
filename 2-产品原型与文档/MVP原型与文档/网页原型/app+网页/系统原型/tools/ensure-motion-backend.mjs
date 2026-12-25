import { spawn } from 'node:child_process'
import { existsSync, openSync, closeSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'

const directory = fileURLToPath(new URL('../backend/', import.meta.url))
const script = fileURLToPath(new URL('../backend/server.ps1', import.meta.url))
const port = Number(process.env.MOTION_BACKEND_PORT || 8010)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid MOTION_BACKEND_PORT')
const origin = 'http://localhost:' + port

async function inspect() {
  let response
  try {
    response = await fetch(origin + '/api/actions', { signal: AbortSignal.timeout(1200) })
  } catch { return { ready: false, occupied: false } }
  try {
    const actions = await response.json()
    return { ready: response.ok && Array.isArray(actions) && actions.every(name => typeof name === 'string'), occupied: true }
  } catch { return { ready: false, occupied: true } }
}

export async function ensureMotionBackend() {
  const existing = await inspect()
  if (existing.ready) {
    console.log('[motion] 动作服务已就绪，复用 ' + origin)
    return
  }
  if (existing.occupied) throw new Error(port + '端口已被其他服务占用，请检查后再启动原型。')
  if (process.platform !== 'win32') throw new Error('请先在Windows启动 backend/server.ps1，再运行网页原型。')
  for (const name of ['server.ps1', 'bin/inertialize_cli.exe', 'bin/retime_cli.exe']) {
    if (!existsSync(new URL('../backend/' + name, import.meta.url))) throw new Error('动作服务文件缺失：' + name)
  }
  const log = openSync(new URL('../backend/motion-backend.log', import.meta.url), 'a')
  let launchError
  let child
  try {
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Port', String(port)], {
      cwd: directory, windowsHide: true, stdio: ['ignore', log, log],
    })
    child.once('error', error => { launchError = error })
  } finally { closeSync(log) }
  try {
    for (let attempt = 0; attempt < 40; attempt++) {
      if (launchError) throw launchError
      if ((await inspect()).ready) {
        console.log('[motion] 已自动启动BVH预览与补帧服务 ' + origin)
        return child
      }
      if (launchError) throw launchError
      if (child.exitCode !== null) throw new Error('动作服务已退出（' + child.exitCode + '），请查看 backend/motion-backend.log。')
      await setTimeout(200)
    }
    throw new Error('动作服务启动失败，请查看 backend/motion-backend.log。')
  } catch (error) {
    child?.kill()
    throw error
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ensureMotionBackend().catch(error => { console.error('[motion] ' + error.message); process.exitCode = 1 })
}
