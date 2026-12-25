export function musicSectionColor(sections, time) {
  const name=sections.find(s=>time>=s.start && time<s.end)?.name || ''
  if (/副歌|chorus/i.test(name)) return '#e79b48'
  if (/桥|bridge/i.test(name)) return '#9073dd'
  if (/器乐|间奏|solo/i.test(name)) return '#72b95a'
  if (/前奏|尾奏|intro|outro/i.test(name)) return '#9da5b3'
  return '#647bf0'
}
