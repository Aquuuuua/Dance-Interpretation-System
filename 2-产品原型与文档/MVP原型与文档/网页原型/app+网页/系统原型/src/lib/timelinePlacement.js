// Find a free destination without restricting clips to their original neighbors.
export function closestNonOverlappingShift(moving,stationary,desired) {
  if(!moving.length)return 0
  const floor=-Math.min(...moving.map(clip=>clip.start))
  const wanted=Math.max(floor,desired)
  const fits=shift=>shift>=floor-1e-7 && moving.every(clip=>stationary.every(other=>
    clip.start+shift+clip.dur<=other.start+1e-7 || clip.start+shift>=other.start+other.dur-1e-7))
  if(fits(wanted))return wanted
  const candidates=[floor,0]
  for(const clip of moving)for(const other of stationary) {
    candidates.push(other.start-clip.start-clip.dur,other.start+other.dur-clip.start)
  }
  const valid=candidates.filter(fits)
  return valid.length ? valid.reduce((best,shift)=>Math.abs(shift-wanted)<Math.abs(best-wanted)?shift:best) : 0
}
