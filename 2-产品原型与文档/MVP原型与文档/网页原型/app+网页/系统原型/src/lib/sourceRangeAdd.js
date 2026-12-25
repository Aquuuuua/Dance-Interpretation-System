export function mountSourceRangeAdd(lane,getSelection,add) {
  const scope=lane.parentElement,button=document.createElement('button')
  button.type='button';button.className='source-range-add';button.textContent='+'
  button.title='添加此选段到音乐轨道';button.setAttribute('aria-label',button.title)
  ;(scope.closest('.layout2,.layout3') || scope).append(button)
  let pointer=null,range=null
  function update() {
    const {duration=0,ranges=[]}=getSelection(),rect=lane.getBoundingClientRect()
    const time=pointer && duration>0 ? (pointer.x-rect.left)/Math.max(1,rect.width)*duration : -1
    range=lane.isConnected && pointer && pointer.y>=rect.top && pointer.y<=rect.bottom+10 ? ranges.find(r=>time>=r.start-12/Math.max(1,rect.width)*duration && time<=r.end+12/Math.max(1,rect.width)*duration) : null
    button.classList.toggle('is-near',!!range && rect.height>0 && rect.width>0)
    if(range) {
      const strip=lane.querySelector('#musicSections,#musicSectionsOverview')?.getBoundingClientRect() || {top:rect.top,height:18}
      button.style.left=Math.max(rect.left+10,Math.min(rect.right-10,rect.left+(range.start+range.end)/2/duration*rect.width))+'px'
      button.style.top=(strip.top+Math.max(0,(strip.height-18)/2))+'px'
    }
  }
  function move(e) { if(e.target===button) return;pointer=e.buttons ? null : {x:e.clientX,y:e.clientY};update() }
  function leave() {pointer=null;update()}
  button.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation()})
  button.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if(range)add({...range});update()})
  document.addEventListener('pointermove',move,true);document.addEventListener('scroll',update,true)
  document.documentElement.addEventListener('pointerleave',leave)
  const observer=new ResizeObserver(update);observer.observe(lane)
  return {update,dispose(){document.removeEventListener('pointermove',move,true);document.removeEventListener('scroll',update,true);document.documentElement.removeEventListener('pointerleave',leave);observer.disconnect();button.remove()}}
}
