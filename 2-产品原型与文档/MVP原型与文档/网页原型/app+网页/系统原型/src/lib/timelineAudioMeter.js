export function createTimelineAudioMeter(fill) {
  let ctx, raf, level=0
  const sources=new Map()
  function attach(audio) {
    if(sources.has(audio))return
    try {
      ctx ||= new (window.AudioContext || window.webkitAudioContext)()
      const source=ctx.createMediaElementSource(audio), analyser=ctx.createAnalyser()
      analyser.fftSize=512;source.connect(analyser);analyser.connect(ctx.destination)
      sources.set(audio,{source,analyser,data:new Uint8Array(512)})
      ctx.resume().catch(()=>{})
    } catch { /* Keep playback available if audio analysis is unsupported. */ }
  }
  function tick(){
    let rms2=0
    sources.forEach(({analyser,data},audio)=>{
      if(audio.paused || audio.muted)return
      analyser.getByteTimeDomainData(data)
      let sum=0;for(const n of data)sum+=((n-128)/128)**2
      rms2+=sum/data.length
    })
    const db=20*Math.log10(Math.max(1e-3,Math.sqrt(rms2)))
    const target=Math.max(0,Math.min(1,(db+60)/60))
    level=target>level?target:level*.85+target*.15
    if(fill){fill.style.width=(level*100)+'%';fill.parentElement.title=`音频电平 ${db<=-60?'−∞':db.toFixed(1)} dBFS`}
    raf=requestAnimationFrame(tick)
  }
  tick()
  return {attach,dispose(){cancelAnimationFrame(raf);sources.forEach(({source,analyser})=>{source.disconnect();analyser.disconnect()});ctx?.close().catch(()=>{});sources.clear()}}
}
