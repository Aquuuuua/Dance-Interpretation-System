export function parseBvhData(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
  const index = lines.findIndex(line => line.trim() === 'MOTION')
  if (index < 0 || !/\bROOT\s+/.test(lines.slice(0, index).join('\n'))) throw new Error('不是有效的 BVH 骨骼文件')
  const count = Number(lines[index + 1]?.match(/^\s*Frames\s*:\s*(\d+)\s*$/i)?.[1])
  const frameTime = Number(lines[index + 2]?.match(/^\s*Frame\s+Time\s*:\s*([\d.eE+-]+)\s*$/i)?.[1])
  const motionLines = lines.slice(index + 3).filter(line => line.trim())
  if (!Number.isInteger(count) || count < 1 || count !== motionLines.length) throw new Error('动作帧数为空或与文件声明不一致')
  if (!Number.isFinite(frameTime) || frameTime <= 0) throw new Error('动作帧率无效')
  return { headerLines:lines.slice(0, index), frameTimeLine:lines[index + 2], frameTime, motionLines }
}
export function sliceBvhData(data, start, end) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end >= data.motionLines.length) throw new Error('请选择有效的动作剪切范围')
  const frames = data.motionLines.slice(start, end + 1)
  return `${data.headerLines.join('\n')}\nMOTION\nFrames: ${frames.length}\n${data.frameTimeLine}\n${frames.join('\n')}\n`
}
