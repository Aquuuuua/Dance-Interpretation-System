export function mountAdaptiveEditorToolbar(toolbar) {
  toolbar.classList.add('adaptive-editor-toolbar')
  const originalItems=[...toolbar.children].filter(node=>node.getClientRects().length)
  const specs=[
    ['音乐选择',item=>!item.matches('#undoBtn,#redoBtn,#programUndoTool,#programRedoTool,#multiSelectToggleBtn,#duplicateSelBtn,#pasteSelBtn,#clearAllTracksBtn,#programMultiTool,#programCopyTool,#programPasteTool,#programClearAllTool,#bladeToggleBtn,#programBladeTool,.playhead-split-controls,.program-split-controls,#transitionToolBtn,.track-size-presets,#shortcutHelpBtn,#programHelpTool')],
    ['整体过渡预览',item=>item.matches('#transitionToolBtn')],
    ['撤销与重做',item=>item.matches('#undoBtn,#redoBtn,#programUndoTool,#programRedoTool')],
    ['素材编辑',item=>item.matches('#multiSelectToggleBtn,#duplicateSelBtn,#pasteSelBtn,#clearAllTracksBtn,#programMultiTool,#programCopyTool,#programPasteTool,#programClearAllTool')],
    ['片段剪辑',item=>item.matches('#bladeToggleBtn,#programBladeTool,.playhead-split-controls,.program-split-controls')],
    ['轨道显示',item=>item.matches('.track-size-presets')],
    ['快捷键',item=>item.matches('#shortcutHelpBtn,#programHelpTool')],
  ]
  const items=specs.flatMap(([label,matches])=>{
    const children=originalItems.filter(matches)
    if(!children.length)return []
    const group=document.createElement('div')
    group.className='editor-toolbar-group';group.setAttribute('role','group');group.setAttribute('aria-label',label)
    group.append(...children);toolbar.append(group)
    return [group]
  })
  const source=items.shift()
  const pinned=items.find(item=>item.getAttribute('aria-label')==='整体过渡预览')
  if(pinned) {items.splice(items.indexOf(pinned),1);pinned.classList.add('editor-toolbar-pinned')}
  const strip=document.createElement('div')
  strip.className='editor-toolbar-content';strip.append(...items);toolbar.append(strip)
  if(pinned)toolbar.append(pinned)
  let frame=0,disposed=false
  function update() {
    if(disposed || !toolbar.isConnected || !toolbar.getClientRects().length) return
    const style=getComputedStyle(toolbar)
    const root=toolbar.closest('.layout2,.layout3')
    const row=root?.querySelector('#tracksWrap>.track-row,#programTimelineWrap .track-row')
    const label=row?.querySelector(':scope>.track-name,:scope>.track-label')
    const reserve=(label?.offsetWidth || 108)+(parseFloat(row && getComputedStyle(row).columnGap)||0)
    if(source)source.style.width=Math.max(100,reserve-(parseFloat(style.paddingLeft)||0))+'px'
    const available=toolbar.clientWidth-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0)-(source?.getBoundingClientRect().width || 0)-(pinned?.getBoundingClientRect().width || 0)
    strip.style.zoom='1'
    const natural=strip.getBoundingClientRect().width
    let scale=Math.min(1,Math.max(1,available-1)/Math.max(1,natural))
    strip.style.zoom=String(scale)
    // Browser zoom rounds fonts and borders; correct against the final painted width.
    for(let i=0;i<3;i++) {
      const actual=strip.getBoundingClientRect().width
      if(actual<=available)break
      scale*=Math.max(1,available-1)/actual;strip.style.zoom=String(scale)
    }
  }
  function schedule() {cancelAnimationFrame(frame);frame=requestAnimationFrame(update)}
  const observer=new ResizeObserver(schedule);observer.observe(toolbar)
  window.addEventListener('resize',schedule)
  update()
  return ()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('resize',schedule);originalItems.forEach(item=>toolbar.insertBefore(item,strip));source?.remove();pinned?.remove();strip.remove();toolbar.classList.remove('adaptive-editor-toolbar')}
}
