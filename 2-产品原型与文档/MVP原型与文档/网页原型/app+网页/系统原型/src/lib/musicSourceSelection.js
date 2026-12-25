// Treat the whole waveform as a section target without turning a drag into a click.
export function bindMusicSourceSelection(lane,getSource,select) {
  let down=null
  const ignored='button,input,select,.pending-edge,.trim-handle'
  function start(e) {
    down=e.button===0 && !e.target.closest(ignored) ? {x:e.clientX,y:e.clientY} : null
  }
  function click(e) {
    const from=down;down=null
    if(!from || e.target.closest(ignored+', [data-i], [data-source-section]')) return
    if(Math.hypot(e.clientX-from.x,e.clientY-from.y)>4) return
    const source=getSource(),rect=lane.getBoundingClientRect()
    if(!source || !rect.width) return
    const time=Math.max(0,Math.min(source.duration-.0001,(e.clientX-rect.left)/rect.width*source.duration))
    const index=source.sections.findIndex(section=>time>=section.start && time<section.end)
    if(index>=0) select(source.sections[index],index)
  }
  const cancel=()=>{down=null}
  lane.addEventListener('pointerdown',start,true);lane.addEventListener('click',click);lane.addEventListener('pointercancel',cancel)
  return ()=>{lane.removeEventListener('pointerdown',start,true);lane.removeEventListener('click',click);lane.removeEventListener('pointercancel',cancel)}
}
