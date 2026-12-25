export const ACTION_SOURCES = {
  text: { label: '图文生成', description: '用文字描述动作，也可添加姿态关键帧。' },
  music: { label: '音乐生成', description: '选取一段音乐，生成与节奏匹配的动作。' },
  video: { label: '视频映射', description: '从视频中的人物动作提取骨骼。' },
  bvh: { label: 'BVH 导入', description: '导入已有骨骼数据，支持一次选择多个文件。' },
}

export function actionSourceKey(action) {
  if (ACTION_SOURCES[action.sourceKey]) return action.sourceKey
  const source = String(action.source || '')
  if (source.includes('音乐')) return 'music'
  if (/文字|图文|关键帧/.test(source)) return 'text'
  if (source.includes('视频')) return 'video'
  if (action.sourceName && !action.isDemoSource) return 'bvh'
  return ''
}

export function actionSourceLabel(action) {
  return ACTION_SOURCES[actionSourceKey(action)]?.label || '来源未记录'
}

export function generationRoute(source, query = {}) {
  return { name: 'motion-generator', params: { source: source === 'text' ? '' : source }, query }
}
