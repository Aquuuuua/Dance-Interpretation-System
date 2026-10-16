import { reactive } from 'vue'

// 我的队形模板：用户在节目编排页①队形编排里手动调完站位后自己存的模板，跟内置的
// 三角形站位轮换/一字横排/圆形环绕是同一套坐标体系（0~100% 的"整个舞台"坐标，不是
// 绑了某张地图之后收窄过的坐标），这样存出来的模板换到别的节目/别的地图也能正常应用。
// 模块级 reactive 单例，session 内跨节目共享，刷新页面会重置（跟这个原型里其它 mock 数据一致）。
export const myFormationTemplates = reactive([])

let seq = 1
export function saveFormationTemplate(name, positions) {
  const tpl = {
    id: 'ft' + (seq++),
    name,
    positions: positions.map(p => p.slice()),
    createdAt: new Date().toISOString().slice(0, 10),
  }
  myFormationTemplates.push(tpl)
  return tpl
}

export function removeFormationTemplate(id) {
  const idx = myFormationTemplates.findIndex(t => t.id === id)
  if (idx >= 0) myFormationTemplates.splice(idx, 1)
}
