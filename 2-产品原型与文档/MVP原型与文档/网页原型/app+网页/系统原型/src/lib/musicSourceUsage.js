export function mountMusicSourceUsage(lane, summary, getData) {
  const used=document.createElement('div'), cursor=document.createElement('div')
  used.className='source-used-ranges'; cursor.className='source-time-cursor'
  lane.append(used,cursor)
  let signature=''
  function update() {
    const {duration=0,ranges=[],time=null}=getData()
    const next=JSON.stringify([duration,ranges])
    if(next!==signature) {
      signature=next; used.replaceChildren()
      ranges.forEach(range=>{
        const start=Math.max(0,range.start),end=Math.min(duration,range.end)
        if(duration<=0 || end<=start) return
        const segment=document.createElement('span')
        segment.style.left=start/duration*100+'%';segment.style.width=(end-start)/duration*100+'%'
        segment.title=`已使用原曲 ${start.toFixed(1)}–${end.toFixed(1)}秒`
        used.append(segment)
      })
      if(summary) { summary.textContent=`已用 ${ranges.length} 段`;summary.title='蓝色底条标记已加入编排的原曲范围' }
    }
    cursor.hidden=time==null || duration<=0
    if(!cursor.hidden) cursor.style.left=Math.max(0,Math.min(100,time/duration*100))+'%'
  }
  return {update,dispose(){used.remove();cursor.remove()}}
}
