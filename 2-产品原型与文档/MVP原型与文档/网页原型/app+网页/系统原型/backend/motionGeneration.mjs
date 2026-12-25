import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { MAX_GENERATION_SECONDS, MAX_MUSIC_GENERATION_SECONDS, MAX_VIDEO_GENERATION_SECONDS, MAX_TEXT_SEGMENT_LENGTH } from '../src/lib/motionGenerationLimits.js'
import { MEGADANCE_GENRES } from '../src/lib/megadanceGenres.js'

const exec = promisify(execFile)
const limitBytes = 150 * 1024 * 1024
const timeout = 15 * 60 * 1000
const retained = 24 * 60 * 60 * 1000
const styles = ['Popular', 'Ballet', 'Latin', 'Modern', 'Folk', 'Classic']
const controllers = new Map()
const jobs = new Map()

const modelStatus = (available, label, detail) => ({ available, label, detail, maxCandidates: 1 })
function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}
function publicJob(job) {
  const { id, status, label, stage, error, candidates } = job
  return { id, status, label, stage, error, candidates: candidates?.map(({ bvh, ...info }) => info) }
}
function parseModelOptions(source, form, { detectPeople = false } = {}) {
  const input = JSON.parse(String(form.get('input') || '{}'))
  if (input.model !== source) throw new Error('生成方式不匹配')
  const maximum = source === 'music' ? MAX_MUSIC_GENERATION_SECONDS
    : source === 'video' ? MAX_VIDEO_GENERATION_SECONDS : MAX_GENERATION_SECONDS
  if (detectPeople && (!Number.isFinite(input.duration) || input.duration <= 0)) throw new Error('素材时长无效')
  if (!detectPeople && (!Number.isFinite(input.duration) || input.duration < 1 || input.duration > maximum)) {
    throw new Error(`单次处理 1–${maximum} 秒`)
  }
  if (input.count !== 1) throw new Error('每次只能生成一条动作')
  if (source === 'text' && Array.isArray(input.textSegments) &&
      input.textSegments.some(segment => typeof segment?.text === 'string' && segment.text.length > MAX_TEXT_SEGMENT_LENGTH)) {
    throw new Error(`每段动作描述最多 ${MAX_TEXT_SEGMENT_LENGTH} 字`)
  }
  if (source === 'video' || source === 'music') {
    const range = source === 'music' ? input.music : input.video
    if (!range || !Number.isFinite(range.from) || !Number.isFinite(range.to) || range.from < 0 ||
        range.to <= range.from || Math.abs(range.to - range.from - input.duration) > .02) throw new Error('素材选段无效')
    if (source === 'video' && !detectPeople && range.to - range.from > MAX_VIDEO_GENERATION_SECONDS + 1e-8) {
      throw new Error('视频选段最长 ' + MAX_VIDEO_GENERATION_SECONDS / 60 + ' 分钟')
    }
    if (source === 'music' || !range.detectionId) {
      const media = form.get('media')
      if (!(media instanceof File) || media.size === 0) throw new Error('缺少音频或视频文件')
    }
  }
  if (source === 'music') {
    const { musicModel = 'infinitedance', style, turnThreshold, retainedTurn } = input.parameters || {}
    if (musicModel === 'megadance') {
      if (!Object.hasOwn(MEGADANCE_GENRES, style)) throw new Error('请选择 MEGADance 支持的舞种')
    } else {
      if (musicModel !== 'infinitedance' || !styles.includes(style)) throw new Error('请选择支持的音乐模型和舞种')
      if (!Number.isFinite(turnThreshold) || turnThreshold <= 0 || turnThreshold > 360 ||
          !Number.isFinite(retainedTurn) || retainedTurn < 0 || retainedTurn >= turnThreshold) {
        throw new Error('转身阈值须大于 0° 且不超过 360°，保留转角须大于或等于 0° 并小于阈值')
      }
    }
  }
  if (source === 'video' && (![15, 24, 30].includes(input.parameters?.fps) ||
      !Number.isFinite(input.parameters?.confidence) || input.parameters.confidence < .2 || input.parameters.confidence > .9)) {
    throw new Error('视频采样率或检测置信度无效')
  }
  if (source === 'video' && input.video.crop != null) {
    const { left, top, right, bottom } = input.video.crop
    if (![left, top, right, bottom].every(value => Number.isFinite(value) && value >= 0 && value <= 1) ||
        right - left < .05 - 1e-8 || bottom - top < .05 - 1e-8) {
      throw new Error('视频画面裁剪范围无效')
    }
  }
  return input
}
async function readBytes(request, limit, errorMessage) {
  let size = 0
  const chunks = []
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > limit) { request.resume(); throw new Error(errorMessage) }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
async function readForm(request) {
  const body = await readBytes(request, limitBytes, '素材过大，请先剪短视频或音频后重试')
  return new Request('http://localhost', { method: 'POST', headers: { 'Content-Type': request.headers['content-type'] || '' },
    body }).formData()
}
function normalizeResult(result, expectedCount) {
  if (!Array.isArray(result?.candidates) || !result.candidates.length || result.candidates.length > expectedCount) throw new Error('服务应返回一条有效的动作')
  return result.candidates.map((candidate, index) => {
    if (typeof candidate.bvh !== 'string' || !/^\s*HIERARCHY\b/.test(candidate.bvh) || !/\nMOTION[ \t]*\r?\n/.test(candidate.bvh)) {
      throw new Error('服务没有返回可用的 BVH')
    }
    return {
      index, name: typeof candidate.name === 'string' ? candidate.name.slice(0, 100) : '',
      skeleton: candidate.skeleton === 'robot' ? 'robot' : 'human', bvh: candidate.bvh,
    }
  })
}
function workerError(error) {
  const message = String(error?.stderr || '').split(/\r?\n/).findLast(line => line.startsWith('POSE:'))
  if (message) return new Error(message.slice(5).trim())
  return new Error(error.killed ? '视频处理超时，请缩短选段再试' : '本机视频姿态服务执行失败，请检查运行环境')
}

export function motionGenerationPlugin(projectDirectory, environment = process.env) {
  const serviceRoot = resolve(projectDirectory, environment.MOTION_CODE_DIR || '../../../动作生成/代码服务')
  const profile = resolve(serviceRoot, 'bvh_refine_1112/examples/J_ShortDance16_JazzWalk.bvh')
  const poseModel = resolve(projectDirectory, environment.MOTION_VIDEO_MODEL || 'backend/runtime/pose_landmarker_full.task')
  const posePackages = environment.MOTION_VIDEO_PACKAGES || ''
  const posePython = environment.MOTION_VIDEO_PYTHON || 'python'
  const script = resolve(projectDirectory, 'backend/videoPose.py')
  const imagePoseScript = resolve(projectDirectory, 'backend/keyframePose.py')
  const poseEnv = { ...process.env, ...(posePackages ? { PYTHONPATH: posePackages } : {}), PYTHONIOENCODING: 'utf-8' }
  const tempRoot = resolve(tmpdir())
  const videoDetections = new Map()
  const detectionLifetime = 30 * 60 * 1000
  let findingPeople = false
  const endpoints = {
    text: environment.MOTION_KIMODO_ENDPOINT,
    music: environment.MOTION_INFINITEDANCE_ENDPOINT,
    megadance: environment.MOTION_MEGADANCE_ENDPOINT,
  }
  const tokens = { text: environment.MOTION_KIMODO_TOKEN, music: environment.MOTION_INFINITEDANCE_TOKEN, megadance: environment.MOTION_MEGADANCE_TOKEN }
  function capabilities() {
    const videoReady = existsSync(poseModel) && existsSync(profile)
    return {
      text: modelStatus(!!endpoints.text, 'Kimodo', endpoints.text ? '由 Linux GPU 服务处理' : '待配置 Linux GPU 上的 Kimodo 服务'),
      music: modelStatus(!!endpoints.music, 'InfiniteDance', endpoints.music ? '由 Linux GPU 服务处理' : '待配置 Linux GPU 上的 InfiniteDance 服务'),
      megadance: modelStatus(!!endpoints.megadance, 'MEGADance', endpoints.megadance ? '由 MEGADance 服务处理' : 'MEGADance 服务尚未连接'),
      video: modelStatus(videoReady, 'MediaPipe Pose', videoReady ? '本机人体姿态提取，输出人体 BVH' : '本机缺少视频模型或人体骨架资源'),
    }
  }

  async function extractKeyframePose(request, response) {
    const type = (request.headers['content-type'] || '').split(';')[0]
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) {
      request.resume()
      return json(response, 415, { error: '请使用 PNG、JPG 或 WebP 图片。' })
    }
    if (!existsSync(poseModel)) {
      request.resume()
      return json(response, 503, { error: '姿态提取服务暂不可用。' })
    }
    const controller = new AbortController()
    response.once('close', () => controller.abort())
    let body
    try { body = await readBytes(request, 8 * 1024 * 1024, '图片过大，请缩小后重试。') }
    catch (error) { if (!controller.signal.aborted) json(response, 400, { error: error.message }); return }
    if (controller.signal.aborted) return
    if (!body.length) return json(response, 400, { error: '未收到图片。' })
    try {
      const worker = exec(posePython, [imagePoseScript, '--model', poseModel], {
        signal: controller.signal, timeout: 120000, windowsHide: true, env: poseEnv,
      })
      worker.child.stdin.on('error', () => {})
      worker.child.stdin.end(body)
      const { stdout } = await worker
      const result = JSON.parse(stdout)
      if (!controller.signal.aborted) return json(response, result.error ? 422 : 200, result)
    } catch {
      if (!controller.signal.aborted) return json(response, 503, { error: '姿态提取失败，请重新上传图片。' })
    }
  }

  function videoOptions(input) {
    return [
      '--from', String(input.video.from), '--to', String(input.video.to),
      '--fps', String(input.parameters.fps), '--confidence', String(input.parameters.confidence),
      ...(input.video.crop ? ['--crop', ...['left', 'top', 'right', 'bottom'].map(key => String(input.video.crop[key]))] : []),
    ]
  }
  function removeVideoWork(work) {
    if (work && dirname(work) === tempRoot && basename(work).startsWith('prototype-pose-')) {
      return rm(work, { recursive: true, force: true }).catch(() => {})
    }
  }
  async function findVideoPeople(request, response) {
    if (!capabilities().video.available) {
      request.resume()
      return json(response, 503, { error: '视频人物查找服务暂不可用' })
    }
    if (findingPeople) {
      request.resume()
      return json(response, 429, { error: '正在查找另一段视频的人物，请稍后再试' })
    }
    findingPeople = true
    const controller = new AbortController()
    response.once('close', () => controller.abort())
    let work
    try {
      const form = await readForm(request)
      const input = parseModelOptions('video', form, { detectPeople: true })
      const file = form.get('media')
      if (!(file instanceof File) || !file.size) throw new Error('请选择视频文件')
      if (controller.signal.aborted) return
      work = await mkdtemp(join(tempRoot, 'prototype-pose-'))
      const source = join(work, 'source.video')
      const output = join(work, 'people.npz')
      await writeFile(source, Buffer.from(await file.arrayBuffer()))
      if (controller.signal.aborted) return
      let result
      try {
        const { stdout } = await exec(posePython, [script, '--input', source, '--output', output,
          '--model', poseModel, '--find-people', ...videoOptions(input)], {
          signal: controller.signal, timeout,
          windowsHide: true, env: poseEnv, maxBuffer: 12 * 1024 * 1024,
        })
        result = JSON.parse(stdout)
      } catch (error) { throw workerError(error) }
      if (controller.signal.aborted) return
      if (!result.people.length) return json(response, 200, result)
      const id = crypto.randomUUID()
      const tracks = await readFile(output)
      for (const [key, saved] of videoDetections) if (Date.now() > saved.expires) videoDetections.delete(key)
      if (videoDetections.size >= 6) videoDetections.delete(videoDetections.keys().next().value)
      videoDetections.set(id, {
        tracks, video: input.video, parameters: input.parameters,
        people: new Set(result.people.map(person => person.id)),
        expires: Date.now() + detectionLifetime,
      })
      return json(response, 200, { ...result, id })
    } catch (error) {
      if (!controller.signal.aborted) return json(response, 422, { error: error.message || '未能完成查找人物' })
    } finally {
      await removeVideoWork(work)
      findingPeople = false
    }
  }
  function selectionFor(input) {
    const { detectionId, personId } = input.video
    if (!detectionId) return null
    const saved = videoDetections.get(detectionId)
    if (!saved || Date.now() > saved.expires || saved.parameters.fps !== input.parameters.fps ||
        saved.parameters.confidence !== input.parameters.confidence) {
      throw new Error('人物查找结果已失效，请重新查找并选择人物')
    }
    const { from, to, crop } = input.video
    if (from < saved.video.from - 1e-6 || to > saved.video.to + 1e-6) {
      throw new Error('选段超出已查找的人物范围，请重新查找')
    }
    const previousCrop = saved.video.crop
    if (previousCrop && ['left', 'top', 'right', 'bottom'].some(key => previousCrop[key] !== crop?.[key])) {
      throw new Error('画面裁剪范围已变化，请重新查找人物')
    }
    if (!saved.people.has(personId)) throw new Error('请选择要提取的人物')
    return { tracks: saved.tracks, personId, crop: previousCrop ? null : crop }
  }
  async function inferVideo(job, form, input, signal, selection) {
    const work = await mkdtemp(join(tempRoot, 'prototype-pose-'))
    try {
      const output = join(work, 'result.bvh')
      const common = [script, '--output', output, '--profile', profile, '--fps', String(input.parameters.fps)]
      let args
      if (selection) {
        const tracks = join(work, 'people.npz')
        await writeFile(tracks, selection.tracks)
        args = [...common, '--input', tracks, '--person', String(selection.personId),
          '--from', String(input.video.from), '--to', String(input.video.to),
          ...(selection.crop ? ['--crop', ...['left', 'top', 'right', 'bottom'].map(key => String(selection.crop[key]))] : []),
        ]
        job.stage = '生成所选人物的 BVH 动作'
      } else {
        const videoPath = join(work, 'source.video')
        await writeFile(videoPath, Buffer.from(await form.get('media').arrayBuffer()))
        args = [...common, '--input', videoPath, '--model', poseModel, ...videoOptions(input)]
        job.stage = '提取选段内的人体姿态'
      }
      try { await exec(posePython, args, { signal, windowsHide: true, env: poseEnv }) }
      catch (error) { throw workerError(error) }
      return { candidates: [{ bvh: await readFile(output, 'utf8'), skeleton: 'human' }] }
    } finally { await removeVideoWork(work) }
  }
  async function inferRemote(job, form, signal) {
    job.stage = '等待 GPU 模型返回'
    const token = tokens[job.engine]
    const response = await fetch(endpoints[job.engine], { method: 'POST', body: form, signal,
      headers: token ? { Authorization: 'Bearer ' + token } : {} })
    const result = await response.json().catch(() => null)
    if (!response.ok) throw new Error(typeof result?.error === 'string' ? result.error.slice(0, 250) : '模型服务返回错误（' + response.status + '）')
    return result
  }
  async function generate(job, form, input, selection) {
    const controller = new AbortController()
    controllers.set(job.id, controller)
    const processingTimeout = input.model === 'music' ? Math.max(timeout, (180 + input.duration * 8) * 1000)
      : input.model === 'video' ? Math.max(120000, Math.ceil((60 + input.duration * 8) * 1000)) : timeout
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(processingTimeout)])
    try {
      const result = input.model === 'video' ? await inferVideo(job, form, input, signal, selection) : await inferRemote(job, form, signal)
      if (job.status === 'cancelled') return
      job.candidates = normalizeResult(result, input.count)
      job.status = 'ready'
    } catch (error) {
      if (job.status !== 'cancelled') {
        job.status = 'failed'
        job.error = (signal.aborted ? '处理超时，草稿可重新提交' : error.message) || '动作生成失败'
      }
    } finally { controllers.delete(job.id); job.finishedAt = Date.now() }
  }

  async function handler(request, response, next) {
    const path = (request.url || '').split('?')[0]
    if (path !== '/api/motion-generation' && !path.startsWith('/api/motion-generation/')) return next()
    for (const [id, job] of jobs) if (job.finishedAt && Date.now() - job.finishedAt > retained) jobs.delete(id)
    if (path === '/api/motion-generation' && request.method === 'GET') return json(response, 200, capabilities())
    if (path === '/api/motion-generation/keyframe-pose' && request.method === 'POST') return extractKeyframePose(request, response)
    if (path === '/api/motion-generation/video-people' && request.method === 'POST') return findVideoPeople(request, response)
    const parts = path.split('/').slice(3)
    const [key, resource, index] = parts
    if (request.method === 'POST' && ['text', 'music', 'video'].includes(key)) {
      const models = capabilities()
      if (!models[key].available && !(key === 'music' && models.megadance.available)) {
        request.resume()
        return json(response, 503, { error: key === 'music' ? '音乐生成服务尚未连接' : models[key].detail })
      }
      if ([...jobs.values()].some(job => job.source === key && job.status === 'running')) {
        request.resume()
        return json(response, 429, { error: '该模型正在处理其他动作，请稍后再提交' })
      }
      try {
        const form = await readForm(request)
        const input = parseModelOptions(key, form)
        const selection = key === 'video' ? selectionFor(input) : null
        const engine = key === 'music' && input.parameters.musicModel === 'megadance' ? 'megadance' : key
        const capability = models[engine]
        if (!capability.available) return json(response, 503, { error: capability.detail })
        if ([...jobs.values()].some(job => job.source === key && job.status === 'running')) {
          return json(response, 429, { error: '该模型正在处理其他动作，请稍后再提交' })
        }
        const job = { id: crypto.randomUUID(), source: key, engine, status: 'running', label: capability.label, stage: '准备输入素材' }
        jobs.set(job.id, job)
        json(response, 202, publicJob(job))
        void generate(job, form, input, selection)
      } catch (error) { return json(response, 400, { error: error.message || '动作输入不完整' }) }
      return
    }
    const job = jobs.get(key)
    if (!job) return json(response, 404, { error: '服务已重启或任务已过期，请重新提交草稿' })
    if (request.method === 'DELETE' && !resource) {
      if (job.status === 'running') { job.status = 'cancelled'; controllers.get(job.id)?.abort() }
      return json(response, 200, publicJob(job))
    }
    if (request.method === 'GET' && resource === 'result' && job.status === 'ready') {
      const result = job.candidates[Number(index)]
      if (!result) return json(response, 404, { error: '找不到此动作' })
      response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return response.end(result.bvh)
    }
    if (request.method === 'GET' && !resource) return json(response, 200, publicJob(job))
    return json(response, 405, { error: '请求方式不支持' })
  }
  return {
    name: 'prototype-motion-generation',
    configureServer(server) { server.middlewares.use(handler) },
    configurePreviewServer(server) { server.middlewares.use(handler) },
  }
}
