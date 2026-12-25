// Keep the buttons attached to the playhead while each track supplies its own edit.
export function mountPausedTrackSplit(overlay, getEntries) {
  const buttons=new Map()
  const scope=overlay.parentElement
  let pointer=null
  let disposed=false
  function revealNearby() {
    const center=overlay.getBoundingClientRect().left+1
    for(const button of buttons.values()) {
      const rect=button.trackLane?.getBoundingClientRect()
      const nearby=pointer && rect && Math.abs(pointer.x-center)<=32 && pointer.y>=rect.top && pointer.y<=rect.bottom
      button.classList.toggle('is-near',!!nearby)
    }
  }
  function move(e) { pointer=e.buttons ? null : {x:e.clientX,y:e.clientY}; revealNearby() }
  function leave() { pointer=null; revealNearby() }
  function update() {
    if(disposed || !overlay.isConnected) return
    const entries=getEntries(), live=new Set(entries.map(entry=>entry.key))
    for(const [key,button] of buttons) if(!live.has(key)) { button.remove(); buttons.delete(key) }
    const top=overlay.getBoundingClientRect().top
    for(const entry of entries) {
      if(!entry.lane) continue
      let button=buttons.get(entry.key)
      if(!button) {
        button=document.createElement('button'); button.type='button'; button.className='paused-track-split'
        button.innerHTML='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 16 20 4M14 12l6 8M4 4l5 6M8 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM8 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/></svg>'
        button.dataset.track=entry.key
        button.addEventListener('pointerdown',e=>e.stopPropagation())
        button.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();button.splitAtPlayhead?.();update()})
        overlay.append(button); buttons.set(entry.key,button)
      }
      button.title=entry.label; button.setAttribute('aria-label',entry.label)
      const rect=entry.lane.getBoundingClientRect()
      button.style.top=(rect.top-top+rect.height/2)+'px'
      button.splitAtPlayhead=entry.split
      button.trackLane=entry.lane
    }
    revealNearby()
  }
  scope.addEventListener('pointermove',move,true)
  scope.addEventListener('pointerleave',leave)
  scope.addEventListener('scroll',revealNearby,true)
  const observer=new ResizeObserver(update)
  observer.observe(overlay)
  return { update, dispose(){disposed=true;observer.disconnect();scope.removeEventListener('pointermove',move,true);scope.removeEventListener('pointerleave',leave);scope.removeEventListener('scroll',revealNearby,true);buttons.forEach(button=>button.remove());buttons.clear()} }
}
