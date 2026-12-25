const colors = new Map()
export function materialTrackColor(key) {
  const id=String(key || 'unnamed')
  if (!colors.has(id)) colors.set(id, (265 + colors.size * 137.508) % 360)
  const hue=colors.get(id)
  return `--clip-fill:hsl(${hue} 58% 87%);--clip-soft:hsl(${hue} 60% 96%);--clip-edge:hsl(${hue} 42% 65%);--clip-ink:hsl(${hue} 38% 24%);`
}
