// 本机灯光台（light_studio，8767 端口）的联动接口：原型只能用 /api/remote 这一个接口。
// 能做的：看状态、发灯光轨和「载入 / 播放 / 停止」（节目编排页），以及场地部署用的：
//   venue 同步灯位（灯光台按灯位生成接线，硬件输出要关着）、identify 让某组灯闪白光、aim 把某组灯头转到指定位置、discover 广播找转换器。
// 真灯亮不亮仍由灯光台上的「硬件输出」开关决定，原型开不了。
export const LIGHT_CONSOLE = 'http://localhost:8767'

export async function consoleState() {
  const r = await fetch(LIGHT_CONSOLE + '/api/remote')
  return r.json()
}
export async function consoleCall(body) {
  let r
  try {
    r = await fetch(LIGHT_CONSOLE + '/api/remote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new Error('连不上本机灯光台（8767）：先运行 light_studio')
  }
  const data = await r.json()
  if (!r.ok) throw new Error(data.error || '灯光台拒绝了请求')
  return data
}
// DMX 水平 / 俯仰值和角度互换：水平以 127.5 为正中，俯仰以 128 为正中（朝上），按这种灯的行程换算
export const panDeg = (dmx, range = 540) => Math.round((dmx - 127.5) / 255 * range)
export const tiltDeg = (dmx, range = 180) => Math.round((dmx - 128) / 255 * range)
