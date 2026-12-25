export const ACTION_PROCESSING_OPTIONS = [
  { key:'denoise', label:'整体去噪', aliases:['去噪'] },
  { key:'smooth', label:'整体平滑', aliases:['平滑'] },
  { key:'footlock', label:'脚步锁定校正', aliases:['脚步锁定'] },
  { key:'returnToStand', label:'回到站姿', aliases:[] },
  { key:'xHeadingLock', label:'x轴朝向锁定', aliases:[] },
]
export function processingStateOf(action) {
  return Object.fromEntries(ACTION_PROCESSING_OPTIONS.map(option => [option.key,
    Array.isArray(action.processingOptions)
      ? !!action.processingOptions.find(item => item.key === option.key)?.checked
      : (action.algos || []).some(label => [option.label, ...option.aliases].includes(label)),
  ]))
}
export function processingOptionsOf(form) {
  return ACTION_PROCESSING_OPTIONS.map(({key,label}) => ({ key,label,checked:!!form[key] }))
}
export function processingChanged(form, original) {
  return ACTION_PROCESSING_OPTIONS.some(option => !!form[option.key] !== !!original[option.key])
}
