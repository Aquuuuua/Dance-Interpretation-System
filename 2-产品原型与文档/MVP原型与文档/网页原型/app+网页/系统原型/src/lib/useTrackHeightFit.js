import { onMounted, onBeforeUnmount, nextTick, watch, unref } from 'vue'

// Keep the fit mode tied to the viewport, not to timeline duration or zoom.
export function useTrackHeightFit(root, { alignSidebar = false, forceFit = null, sidebarAnchor = null } = {}) {
  let dispose = () => {}
  onMounted(async () => {
    await nextTick()
    const el = root.value
    if (!el) return
    const presets = el.querySelector('.track-size-presets')
    if (!presets) return
    const original=[...presets.querySelectorAll('[data-track-size]')]
    original.forEach(item=>item.remove())
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.trackSize = 'fit'
    button.setAttribute('aria-pressed', 'false')
    button.title = '自动调整轨道行高，填满窗口底部'
    button.innerHTML = '<svg class="editor-tool-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3h16M4 21h16M12 5v14m-4-10 4-4 4 4m-8 6 4 4 4-4"/></svg>适应'
    presets.append(button)
    const free=document.createElement('button')
    free.type='button';free.dataset.trackSize='free';free.title='自由调整轨道行高'
    free.innerHTML='<svg class="editor-tool-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16M4 20h16M12 7v10m-3-7 3-3 3 3m-6 4 3 3 3-3"/></svg>自由调节'
    const controls=document.createElement('span');controls.className='track-height-free-controls';controls.hidden=true
    const slider=document.createElement('input');slider.type='range';slider.min='40';slider.max='640';slider.step='2';slider.setAttribute('aria-label','自由调整轨道行高')
    const value=document.createElement('output');value.setAttribute('aria-live','polite')
    controls.append(slider,value);presets.append(free,controls)
    let active = true
    presets.querySelectorAll('[data-track-size]').forEach(item => item.setAttribute('aria-pressed', String(item === button)))
    let frame = 0
    const timeline = el.querySelector('#programTimelineWrap') || el.querySelector('.timeline-wrap')
    if (!timeline) { button.remove();free.remove();controls.remove();presets.append(...original);return }
    const target = el.querySelector('#programTimelineWrap') || el
    const bottomNode = el.querySelector('#tlZoomBar') || timeline
    const sidebar = alignSidebar ? el.querySelector('.rightstack > .rightpanel') : null
    let savedMode=null
    function syncMode() {
      presets.querySelectorAll('[data-track-size]').forEach(item=>item.setAttribute('aria-pressed',String(item===(active?button:free))))
      controls.hidden=active
    }
    function update() {
      if (!el.isConnected || !el.getClientRects().length) return
      const timelineVisible = timeline.getClientRects().length > 0
      if (active && timelineVisible) {
        const rows = [...timeline.querySelectorAll('.track-row')].filter(row =>
          row.getClientRects().length && (row.querySelector('#actionLane, #zoomLane') ||
            row.querySelector(':scope > .track-lane:not(.ruler-lane)')))
        if (rows.length) {
          const current = parseFloat(getComputedStyle(target).getPropertyValue('--editor-track-height')) || (target === el ? 56 : 72)
          const bottom = Math.max(timeline.getBoundingClientRect().bottom, bottomNode.getBoundingClientRect().bottom)
          const edge=parseFloat(getComputedStyle(el).getPropertyValue('--editor-edge-gap')) || 16
          const next = Math.max(40, Math.round((current + (window.innerHeight - edge - bottom) / rows.length) * 10) / 10)
          if (Math.abs(next - current) > .2) {
            target.style.setProperty('--editor-track-height', next + 'px')
            window.dispatchEvent(new Event('resize'))
          }
        }
      }
      if (sidebar) {
        // A hidden timeline has a zero-sized box. Other workspaces must align
        // against their own visible content rather than collapse the sidebar.
        const anchorSelector = unref(sidebarAnchor)
        const anchor = anchorSelector ? el.querySelector(anchorSelector) : timeline
        if (!anchor?.getClientRects().length || !sidebar.getClientRects().length) return
        const box = sidebar.getBoundingClientRect()
        const left = anchor.getBoundingClientRect()
        if (box.left >= left.right - 10) {
          const bottom = anchor === timeline ? Math.max(left.bottom, bottomNode.getBoundingClientRect().bottom) : left.bottom
          const next = Math.max(0, bottom - box.top)
          sidebar.style.height = next + 'px'
          sidebar.style.boxSizing = 'border-box'
          sidebar.style.overflowY = 'auto'
        } else sidebar.style.removeProperty('height')
      }
    }
    function schedule() { cancelAnimationFrame(frame); frame = requestAnimationFrame(update) }
    function click(event) {
      if(unref(forceFit))return
      const choice = event.target.closest('[data-track-size]')
      if (!choice || !presets.contains(choice)) return
      active = choice === button
      presets.querySelectorAll('[data-track-size]').forEach(item => item.setAttribute('aria-pressed', String(item === choice)))
      controls.hidden=active
      if(!active) {
        const current=Math.round(parseFloat(getComputedStyle(target).getPropertyValue('--editor-track-height')) || 72)
        slider.max=String(Math.max(640,current));slider.value=String(current);value.textContent=String(current)
      }
      schedule()
      window.dispatchEvent(new Event('resize'))
    }
    slider.addEventListener('input',()=>{
      active=false;target.style.setProperty('--editor-track-height',slider.value+'px');value.textContent=slider.value
      window.dispatchEvent(new Event('resize'));schedule()
    })
    presets.addEventListener('click', click)
    const stopForceWatch=watch(()=>!!unref(forceFit),forced=>{
      if(forced) {
        savedMode={active,height:target.style.getPropertyValue('--editor-track-height')}
        active=true;syncMode()
      } else if(savedMode) {
        active=savedMode.active
        if(savedMode.height)target.style.setProperty('--editor-track-height',savedMode.height)
        else target.style.removeProperty('--editor-track-height')
        savedMode=null;syncMode()
      }
      schedule()
      window.dispatchEvent(new Event('resize'))
    },{immediate:true,flush:'post'})
    const stopAnchorWatch = watch(() => unref(sidebarAnchor), schedule, { flush:'post' })
    const observer = new ResizeObserver(schedule)
    observer.observe(timeline)
    const preview = el.querySelector('.resizable-preview-area')
    if (preview) observer.observe(preview)
    window.addEventListener('resize', schedule)
    schedule()
    dispose = () => { stopForceWatch();stopAnchorWatch();observer.disconnect(); cancelAnimationFrame(frame); window.removeEventListener('resize', schedule); presets.removeEventListener('click', click); button.remove();free.remove();controls.remove();presets.append(...original) }
  })
  onBeforeUnmount(() => dispose())
}
