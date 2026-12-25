import { parseBvhData, sliceBvhData } from './bvhData'
let samplePromise
async function sample() {
  if (!samplePromise) samplePromise = fetch(import.meta.env.BASE_URL+'demo/action-sample.bvh').then(async response=>{
    if (!response.ok) throw new Error('演示骨架加载失败')
    return parseBvhData(await response.text())
  }).catch(error=>{samplePromise=null;throw error})
  return samplePromise
}
function attach(action, parsed, start, end, sourceName) {
  if (action.bvhText || action.sourceBvhText) return
  // Retime a clearly labelled demo to the example's displayed duration. Real
  // uploaded files and their original timing are never replaced.
  const duration=Number(action.duration)>0 ? Number(action.duration) : parsed.motionLines.length*parsed.frameTime
  const frameTime = duration / (end - start + 1)
  const text = sliceBvhData({ ...parsed, frameTime, frameTimeLine: 'Frame Time: ' + frameTime }, start, end)
  Object.assign(action, { bvhText: text, sourceBvhText: text, sourceName, sourceStartFrame: 0,
    sourceEndFrame: end - start, frameTime, duration, isDemoSource: true })
}

export async function attachDemoMotion(action) {
  if (action.bvhText || action.sourceBvhText) return
  const parsed = await sample()
  attach(action, parsed, 0, parsed.motionLines.length - 1, '演示骨架.bvh')
}

export async function attachGenerationDemoMotion(action, input, index) {
  if (action.bvhText || action.sourceBvhText) return
  const parsed = await sample()
  const frames = parsed.motionLines.length
  const length = Math.min(frames, Math.max(1, Math.round(frames * (input.model === 'music' ? .6 : .45))))
  const start = Math.round((frames - length) * (index % 4) / 3)
  const sourceName = (input.model === 'music' ? '音乐生成' : input.model === 'video' ? '视频映射' : '图文生成') + '演示素材.bvh'
  attach(action, parsed, start, start + length - 1, sourceName)
}
