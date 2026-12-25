import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const maxBody = 24 * 1024 * 1024
const parameterKeys = ['foot', 'smooth', 'torso', 'speed']
const contactKeys = ['height_m', 'horizontal_m_s', 'vertical_m_s', 'minimum_s']

function reply(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}

async function readInput(request) {
  let size = 0
  const chunks = []
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maxBody) { request.resume(); return null }
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function configFrom(input) {
  if (!input || typeof input.bvh !== 'string' || !/^\s*HIERARCHY\b/.test(input.bvh)) throw new Error('请上传有效的 BVH 文件。')
  const validStrength = value => Number.isFinite(value) && value >= 0 && value <= 100
  if (!validStrength(input.strength)) throw new Error('精修强度须为 0–100。')
  const config = { strength: input.strength }
  for (const key of parameterKeys) {
    const option = input.settings?.[key]
    if (option == null) continue
    if (typeof option.enabled !== 'boolean' || !validStrength(option.strength)) throw new Error('分项参数无效。')
    config[key] = { enabled: option.enabled, strength: option.strength }
  }
  if (input.contact !== undefined) {
    if (!input.contact || typeof input.contact !== 'object') throw new Error('支撑阈值格式无效。')
    config.contact = {}
    for (const key of contactKeys) {
      const value = input.contact[key]
      if (!Number.isFinite(value) || value <= 0) throw new Error('支撑阈值须为正数。')
      config.contact[key] = value
    }
  }
  if (input.floor_m !== undefined) {
    if (input.floor_m !== null && !Number.isFinite(input.floor_m)) throw new Error('地面高度须为数值。')
    config.floor_m = input.floor_m
  }
  return config
}

export function refineBvhPlugin(projectDirectory) {
  const directory = resolve(projectDirectory, process.env.BVH_REFINE_DIR || '../../../动作生成/代码服务/bvh_refine_1112')
  const python = process.env.BVH_REFINE_PYTHON || 'python'
  const tempRoot = resolve(tmpdir())
  let running = false

  async function handler(request, response, next) {
    if (request.url?.split('?')[0] !== '/api/refine-bvh') return next()
    if (request.method !== 'POST') return reply(response, 405, { error: '请使用 POST。' })
    if (running) {
      request.resume()
      return reply(response, 429, { error: '已有动作正在精修，请稍后再试。' })
    }
    running = true
    let work
    try {
      let input, config
      try {
        input = await readInput(request)
        if (!input) return reply(response, 413, { error: '此 BVH 过大，请先裁出需要精修的片段。' })
        config = configFrom(input)
      } catch (err) {
        return reply(response, 400, { error: err instanceof SyntaxError ? '请求格式无效。' : err.message })
      }
      const cli = join(directory, 'cli.py')
      if (!await stat(cli).catch(() => null)) return reply(response, 503, { error: '未找到本机 BVH 精修工具，可以继续手动评估。' })
      work = await mkdtemp(join(tempRoot, 'prototype-bvh-'))
      const inputPath = join(work, 'motion.bvh')
      const outputPath = join(work, 'result')
      const configPath = join(work, 'config.json')
      await Promise.all([writeFile(inputPath, input.bvh), writeFile(configPath, JSON.stringify(config))])
      await run(python, [cli, inputPath, outputPath, '--config', configPath], {
        cwd: directory, timeout: 110000, windowsHide: true,
      })
      const [bvh, report] = await Promise.all([
        readFile(join(outputPath, 'motion.refined.bvh'), 'utf8'),
        readFile(join(outputPath, 'metrics.json'), 'utf8'),
      ])
      return reply(response, 200, { bvh, metrics: JSON.parse(report).clips[0] })
    } catch (err) {
      const reason = String(err.stderr || '').trim().split(/\r?\n/).at(-1) || ''
      if (err.code === 'ENOENT' || reason.includes('ModuleNotFoundError')) {
        return reply(response, 503, { error: '本机精修工具的 Python 环境不可用，可以继续手动评估。' })
      }
      if (err.killed) return reply(response, 504, { error: '精修超时，请用较短的动作重试。' })
      if (reason.startsWith('Expected') || reason.startsWith('Unexpected')) {
        return reply(response, 422, { error: '自动精修仅支持 G1 Moves 51 关节人体 BVH（Y-up、米制、YXZ）。此文件仍可手动评估、裁剪和入库。' })
      }
      return reply(response, 422, { error: '无法精修此 BVH。请检查动作骨架格式和帧数据。' })
    } finally {
      running = false
      if (work && dirname(work) === tempRoot && basename(work).startsWith('prototype-bvh-')) {
        await rm(work, { recursive: true, force: true }).catch(() => {})
      }
    }
  }
  return {
    name: 'prototype-bvh-refine',
    configureServer(server) { server.middlewares.use(handler) },
    configurePreviewServer(server) { server.middlewares.use(handler) },
  }
}
