export function mountTransitionHoverAction(lane,getEntries) {
  const button=document.createElement('button')
  button.type='button';button.className='transition-hover-action'
  ;(lane.closest('.layout2') || lane.parentElement).append(button)
  let pointer=null,active=null,pressed=null
  const processIcon='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 6h4c5 0 5 12 10 12h4M3 18h4c5 0 5-12 10-12h4"/></svg>'
  const readyIcon='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>'
  function update() {
    const row=lane.getBoundingClientRect()
    active=null
    if(lane.isConnected && row.width && row.height && pointer && pointer.y>=row.top-32 && pointer.y<=row.bottom+8) {
      active=getEntries().find(entry=>{
        const band=entry.band.getBoundingClientRect(),mark=entry.mark.getBoundingClientRect()
        return pointer.x>=Math.min(band.left,mark.left)-40 && pointer.x<=Math.max(band.right,mark.right)+40
      })
    }
    button.classList.toggle('visible',!!active)
    if(!active) return
    const state=active.state(),band=active.band.getBoundingClientRect()
    button.classList.toggle('ready',state==='ready');button.classList.toggle('generating',state==='generating')
    button.disabled=state==='generating'
    const label=active.label || (state==='ready' ? '已处理，点击预览此处过渡' : state==='generating' ? '正在处理此处过渡' : state==='error' ? '处理失败，点击重试此处过渡' : '处理此处过渡')
    button.title=label;button.setAttribute('aria-label',label)
    const iconKey=state==='ready' ? 'ready' : 'process'
    if(button.dataset.icon!==iconKey) {button.innerHTML=iconKey==='ready' ? readyIcon : processIcon;button.dataset.icon=iconKey}
    button.style.left=(band.left+band.width/2)+'px'
    button.style.top=(band.top+band.height/2-12)+'px'
  }
  function move(e) {if(button.contains(e.target)) return;pointer=e.buttons ? null : {x:e.clientX,y:e.clientY};update()}
  function release(e) {
    pointer={x:e.clientX,y:e.clientY}
    update()
    // Drag handlers may rebuild the transition bands on pointerup.
    requestAnimationFrame(update)
  }
  function leave(){pointer=null;update()}
  button.addEventListener('pointerdown',e=>{pressed=active;e.preventDefault();e.stopPropagation()})
  button.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();const entry=pressed||active;pressed=null;entry?.process();update()})
  document.addEventListener('pointermove',move,true);document.addEventListener('scroll',update,true);document.documentElement.addEventListener('pointerleave',leave)
  document.addEventListener('pointerup',release,true)
  document.addEventListener('pointercancel',leave,true)
  const observer=new ResizeObserver(update);observer.observe(lane)
  return {update,dispose(){observer.disconnect();document.removeEventListener('pointermove',move,true);document.removeEventListener('pointerup',release,true);document.removeEventListener('pointercancel',leave,true);document.removeEventListener('scroll',update,true);document.documentElement.removeEventListener('pointerleave',leave);button.remove()}}
}
