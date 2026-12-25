// Wheel zoom keeps the time under the pointer fixed.
export function bindPointerTimelineZoom(viewport,zoom) {
  function wheel(event) {
    if(!event.deltaY) return
    if(event.target.closest('input,select,textarea')) return
    event.preventDefault()
    const unit=event.deltaMode===1 ? 16 : event.deltaMode===2 ? viewport.clientHeight : 1
    const delta=Math.max(-120,Math.min(120,event.deltaY*unit))
    zoom(Math.exp(-delta*.002),event.clientX)
  }
  viewport.addEventListener('wheel',wheel,{passive:false})
  return ()=>viewport.removeEventListener('wheel',wheel)
}
