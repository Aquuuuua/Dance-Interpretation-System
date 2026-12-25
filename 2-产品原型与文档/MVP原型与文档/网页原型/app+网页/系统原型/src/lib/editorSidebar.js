export function mountEditorSidebar(root) {
  const sidebar=root.querySelector(':scope > .rightstack')
  if(!sidebar) return ()=>{}
  root.classList.add('editor-sidebar-layout')
  let width=280,drag=null
  const separator=document.createElement('div')
  separator.className='editor-sidebar-divider'
  separator.tabIndex=0
  separator.setAttribute('role','separator')
  separator.setAttribute('aria-orientation','vertical')
  separator.setAttribute('aria-label','调整信息栏宽度')
  const toggle=document.createElement('button')
  toggle.type='button';toggle.className='editor-sidebar-toggle'
  separator.append(toggle);sidebar.prepend(separator)
  function sync() {
    const collapsed=root.classList.contains('editor-sidebar-collapsed')
    root.style.setProperty('--editor-sidebar-width',width+'px')
    toggle.textContent=collapsed?'‹':'›'
    toggle.title=collapsed?'展开信息栏':'收起信息栏'
    toggle.setAttribute('aria-label',toggle.title)
    toggle.setAttribute('aria-expanded',String(!collapsed))
    separator.setAttribute('aria-valuemin','240')
    separator.setAttribute('aria-valuemax',String(maxWidth()))
    separator.setAttribute('aria-valuenow',String(collapsed?0:Math.round(width)))
  }
  function maxWidth(){return Math.max(240,Math.min(560,root.clientWidth*.45))}
  function setWidth(next){width=Math.max(240,Math.min(maxWidth(),next));sync()}
  toggle.addEventListener('pointerdown',e=>e.stopPropagation())
  function flip(){root.classList.toggle('editor-sidebar-collapsed');sync()}
  toggle.addEventListener('click',flip)
  root.addEventListener('editor-sidebar-toggle',flip)
  function down(e){
    if(e.button!==0 || e.target.closest('button') || root.classList.contains('editor-sidebar-collapsed')) return
    e.preventDefault();separator.setPointerCapture(e.pointerId)
    drag={x:e.clientX,width};root.classList.add('editor-sidebar-resizing')
  }
  function move(e){if(drag)setWidth(drag.width+drag.x-e.clientX)}
  function up(){drag=null;root.classList.remove('editor-sidebar-resizing')}
  separator.addEventListener('pointerdown',down)
  separator.addEventListener('pointermove',move)
  for(const event of ['pointerup','pointercancel','lostpointercapture'])separator.addEventListener(event,up)
  separator.addEventListener('keydown',e=>{
    if(e.target!==separator || !['ArrowLeft','ArrowRight','Home'].includes(e.key))return
    e.preventDefault();setWidth(e.key==='Home'?280:width+(e.key==='ArrowLeft'?16:-16))
  })
  const observer=new ResizeObserver(()=>{if(width>maxWidth())setWidth(width)})
  observer.observe(root);sync()
  return ()=>{observer.disconnect();root.removeEventListener('editor-sidebar-toggle',flip);up();separator.remove();root.classList.remove('editor-sidebar-layout','editor-sidebar-collapsed');root.style.removeProperty('--editor-sidebar-width')}
}
