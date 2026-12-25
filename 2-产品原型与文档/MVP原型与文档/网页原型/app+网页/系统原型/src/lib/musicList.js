import { MUSIC_LIBRARY } from './musicLibraryStore'

// 音乐库：前 5 首是真实音频（4 首歌单 + neon副歌）（能真的试听），后面几首是原型示例数据，没有音频文件。
const SAMPLES = [
  { name: '《启航》主题曲', bpm: 96, duration: 182, creator: '陈曦', createdAt: '2026-09-12 10:02' },
  { name: '开场鼓点 Beat', bpm: 128, duration: 64, creator: '陈曦', createdAt: '2026-09-15 15:40' },
  { name: '节庆欢乐版', bpm: 118, duration: 95, creator: '孙浩', createdAt: '2026-09-23 14:11' },
  { name: '谢幕弦乐', bpm: 72, duration: 120, creator: '郑凯', createdAt: '2026-10-08 16:30' },
]
const REAL_META = [
  { creator: '王铁柱', createdAt: '2026-10-08 19:40' },
  { creator: '王铁柱', createdAt: '2026-09-29 19:49' },
  { creator: '陈曦', createdAt: '2026-09-29 16:00' },
  { creator: '陈曦', createdAt: '2026-09-28 15:39' },
  { creator: '王铁柱', createdAt: '2026-11-01 19:58' }, // neon副歌
]
export const musics = [
  ...MUSIC_LIBRARY.map((m, i) => ({
    id: 'm' + i, name: m.name.replace(/\s*·\s*\d+BPM$/, ''), bpm: m.bpm, duration: m.duration, file: m.file,
    fileName: m.file.split('/').pop(), wave: m.wave, sections: m.sections, ...REAL_META[i],
  })),
  ...SAMPLES.map((m, i) => ({ id: 's' + i, ...m, file: null, fileName: m.name.replace(/[《》\s]/g, '') + '.mp3' })),
]
