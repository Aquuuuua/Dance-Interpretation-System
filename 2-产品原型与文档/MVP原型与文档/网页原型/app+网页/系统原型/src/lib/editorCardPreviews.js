import { startFormationSkeletonPreview } from './proto'
import './editorCardPreviews.css?v=2'

// Same lightweight preview as library cards. Stop off-screen animations and dispose on re-render.
export function mountEditorCardPreviews(container, selector, enabled, kind = 'action') {
  const stops = new Map()
  const states = new Map()
  // Keep the established horizontal cards, including for saved sessions.
  container.dataset.cardView = 'horizontal'
  container.closest('.material-library-panel')?.querySelector('.library-card-view-toggle')?.remove()
  // Fit whole visible rows to the available height without locking the library to three rows.
  let layoutFrame = 0
  let densityTimer = 0
  function initializeDensity() {
    if(!container.isConnected || container.__libraryDensity)return
    const style=getComputedStyle(container)
    const width=container.clientWidth-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0)
    const height=container.clientHeight-(parseFloat(style.paddingTop)||0)-(parseFloat(style.paddingBottom)||0)
    if(width<=0 || height<=0)return
    const gap=parseFloat(style.columnGap)||8
    const defaultColumns=Math.max(1,Number(container.dataset.defaultColumns)||4)
    container.__libraryDensity={
      // Capture the settled default panel at the requested number of columns.
      // Fixed size clamps used to turn smaller screens into 3x2 and larger ones into 5x4.
      width:Math.max(1,Math.floor((width-gap*(defaultColumns-1))/defaultColumns*100)/100),
      height:Math.max(1,(height-gap*2)/3),
    }
    container.style.setProperty('--library-card-min',container.__libraryDensity.width+'px')
    fitRows()
  }
  const fitRows = () => {
    const style = getComputedStyle(container)
    const columnWidth = parseFloat(style.gridTemplateColumns)
    if (columnWidth > 0) container.style.setProperty('--library-square-size', `${columnWidth}px`)
    const height = container.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0)
    if (height <= 0) return
    const gap = parseFloat(style.rowGap) || 0
    const maxRows = Math.max(1, Math.floor((height + gap) / (72 + gap)))
    const idealHeight=container.__libraryDensity?.height || 136
    const rows = Math.min(maxRows, Math.max(1, Math.round((height + gap) / (idealHeight + gap))))
    const rowHeight = Math.max(72, Math.floor((height - gap * (rows - 1)) / rows * 1000) / 1000)
    container.style.setProperty('--library-row-height', `${rowHeight}px`)
  }
  const layoutObserver = new ResizeObserver(() => {
    cancelAnimationFrame(layoutFrame)
    layoutFrame = requestAnimationFrame(fitRows)
    if(!container.__libraryDensity){clearTimeout(densityTimer);densityTimer=setTimeout(initializeDensity,180)}
  })
  layoutObserver.observe(container)
  function sync(cover) {
    const state = states.get(cover)
    const active = state.visible && (enabled || state.hovered || state.focused)
    cover.classList.toggle('is-previewing', active)
    let stop = stops.get(cover)
    if (active && !stop) {
      stop = startFormationSkeletonPreview(cover.querySelector('canvas'), () => [{ x:50, y:91, color:'#6983c6' }], { scaleMul:.32, fitToCanvas:true, noGround:true, interactive:false, theme:'light' })
      stops.set(cover, stop)
    }
    stop?.setPlaying(active && !state.scrubbing)
    if (!active && !enabled && stop) { stop(); stops.delete(cover) }
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const state=states.get(entry.target)
      if(state) state.visible=entry.isIntersecting
      if(state) sync(entry.target)
    }
  })
  const covers = []
  container.querySelectorAll(selector).forEach(card => {
    const cover = document.createElement('div'); cover.className = 'editor-card-preview'
    cover.dataset.materialKind = kind
    cover.tabIndex = 0
    cover.setAttribute('aria-label', (kind === 'dance' ? '舞蹈' : '动作') + '素材预览')
    const placeholder = document.createElement('span')
    placeholder.className = 'material-preview-placeholder'
    placeholder.innerHTML = kind === 'dance'
      ? '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="28" cy="38" r="18"/><ellipse cx="28" cy="38" rx="8" ry="18"/><path d="M10 38h36M28 20v-8M45 7v10m-5-5h10M54 20v7m-3.5-3.5h7"/></svg>'
      : '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="37" cy="12" r="5"/><path d="m32 21-9 14 13 11m-13-11-10 13m19-27 9 13 9 3M32 21l-11 2-10 6"/></svg>'
    cover.appendChild(placeholder)
    const canvas = document.createElement('canvas'); canvas.style.cssText='display:block;width:100%;height:100%'
    const state={visible:false,scrubbing:false,hovered:false,focused:false}; states.set(cover,state)
    cover.title=enabled ? '左右移动鼠标查看动作进度，移出后恢复播放（示意预览）' : kind === 'dance' ? '鼠标移入预览，左右移动控制进度，移出恢复图标（示意预览）' : '鼠标移入播放，移出恢复图标（示意预览）'
    cover.addEventListener('pointerenter', () => { state.hovered=true; sync(cover) })
    cover.addEventListener('focusin', () => { state.focused=true; sync(cover) })
    cover.addEventListener('focusout', e => { if (!cover.contains(e.relatedTarget)) { state.focused=false; sync(cover) } })
    const controls=document.createElement('div'); controls.className='card-preview-controls'
    const progress=document.createElement('input'); progress.type='range'; progress.min='0'; progress.max='100'; progress.step='0.1'; progress.value='0'; progress.setAttribute('aria-label','素材预览进度'); progress.title='拖动查看动作（示意预览）'
    progress.addEventListener('input',()=>stops.get(cover)?.setTime(Number(progress.value)/100*Math.PI*2))
    cover.addEventListener('pointermove',e=>{
      if(!enabled && kind !== 'dance') return
      if(e.pointerType==='touch' || e.buttons || e.target.closest('button,input')) return
      const stop=stops.get(cover)
      if(!stop) return
      const rect=cover.getBoundingClientRect()
      const ratio=Math.max(0,Math.min(1,(e.clientX-rect.left)/Math.max(1,rect.width)))
      state.scrubbing=true
      stop.setPlaying(false)
      stop.setTime(ratio*Math.PI*2)
      progress.value=String(ratio*100)
    })
    const finishScrub=()=>{
      state.scrubbing=false
      state.hovered=false
      sync(cover)
    }
    cover.addEventListener('pointerleave',finishScrub)
    cover.addEventListener('pointercancel',finishScrub)
    for(const event of ['pointerdown','click','dblclick','keydown']) controls.addEventListener(event,e=>e.stopPropagation())
    controls.addEventListener('dragstart',e=>{e.preventDefault();e.stopPropagation()})
    controls.append(progress); cover.append(controls)
    state.progress=progress
    cover.appendChild(canvas); card.prepend(cover); covers.push(cover); observer.observe(cover)
  })
  const timer=setInterval(()=>states.forEach((state,cover)=>{
    const stop=stops.get(cover)
    if(stop && state.visible && !state.scrubbing && document.activeElement!==state.progress) state.progress.value=String((stop.getTime()%(Math.PI*2))/(Math.PI*2)*100)
  }),100)
  return () => { clearInterval(timer);clearTimeout(densityTimer); observer.disconnect(); layoutObserver.disconnect(); cancelAnimationFrame(layoutFrame); stops.forEach(stop => stop()); covers.forEach(cover => cover.remove()); states.clear() }
}
