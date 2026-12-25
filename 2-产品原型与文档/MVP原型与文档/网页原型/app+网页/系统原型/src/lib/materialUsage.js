import { musics } from './musicList'

const normalize = value => String(value ?? '').normalize('NFKC').trim().toLowerCase()
const unique = values => [...new Set(values.filter(Boolean))]

export function matchesSearch(query, ...fields) {
  const value = normalize(query)
  return !value || fields.flat().some(field => normalize(field).includes(value))
}

const classifications = new Set(['上肢', '下肢', '全身', '头部', '有位移', '无位移'])

export function actionClassification(action) {
  const values = action?.tagList?.length ? action.tagList : String(action?.tags || action?.type || '').split(/\s*·\s*|[,，/]\s*/)
  return unique(values.filter(value => classifications.has(value)))
}

export function musicIdForClip(clip) {
  if (!clip || clip.noMusic) return ''
  if (clip.musicIndex != null && clip.musicIndex !== '') {
    const id = 'm' + clip.musicIndex
    if (musics.some(music => music.id === id)) return id
  }
  const name = normalize(clip.name).replace(/\s*·\s*\d+bpm$/, '')
  return musics.find(music => normalize(music.name) === name)?.id || ''
}

function usesRange(clip, block) {
  if (!block) return true
  const end = Number(clip.start || 0) + (Number(clip.srcEnd) - Number(clip.srcStart)) / (clip.rate || 1)
  return end > (block.sourceStart ?? 0) && Number(clip.start || 0) < (block.sourceEnd ?? Infinity)
}

export function danceMusicIds(dance, block) {
  if (!dance) return []
  if (Array.isArray(dance.musicClips)) return unique(dance.musicClips.filter(clip => usesRange(clip, block)).map(musicIdForClip))
  return unique([musicIdForClip({ name: dance.music })])
}

export function programDanceBlocks(program) {
  return (program?.slots || []).flatMap(slot => (slot.blocks || []).filter(block => !block.isTransit && block.danceId))
}

export function programMusicIds(program, findDance) {
  const danceIds = programDanceBlocks(program).flatMap(block => danceMusicIds(findDance(block.danceId), block))
  const clips = program?.audioClips
  const direct = program?.audioOut?.music === false ? []
    : Array.isArray(clips) ? clips.filter(clip => clip.kind !== 'auto').map(musicIdForClip)
    : [musicIdForClip(program?.musicClip), ...(program?.musicClip?.noMusic ? [] : (program?.songs || []).map(name => musicIdForClip({ name })))]
  return unique([...direct, ...danceIds])
}

export function musicUsageLabel(ids) {
  return ids.map(id => musics.find(music => music.id === id)?.name).filter(Boolean).join('、')
}

export function actionsDuringMusic(dance, musicId) {
  const clips = (dance.musicClips || []).filter(clip => musicIdForClip(clip) === musicId)
  return unique((dance.actions || []).filter(action => clips.some(clip => {
    const clipStart = Number(clip.start || 0)
    const clipEnd = clipStart + (clip.srcEnd - clip.srcStart) / (clip.rate || 1)
    return Number(action.start) < clipEnd && Number(action.start) + Number(action.dur) > clipStart
  })).map(action => action.name))
}

export function danceUsesAction(dance, action) {
  return !!action && (dance?.actions || []).some(item => item.sourceActionId
    ? item.sourceActionId === action.id
    : [action.name, action.arrangementName].filter(Boolean).includes(item.name))
}
