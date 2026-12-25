const endpoint = '/api/motion-generation'

async function payload(response) {
  const value = await response.json().catch(() => null)
  if (!response.ok || !value) {
    const error = new Error(value?.error || '动作生成服务暂不可用')
    error.status = response.status
    throw error
  }
  return value
}

export async function motionCapabilities() {
  return payload(await fetch(endpoint))
}

export async function extractImagePose(url, signal) {
  const image = await (await fetch(url, { signal })).blob()
  return payload(await fetch(endpoint + '/keyframe-pose', { method: 'POST', body: image, signal }))
}

export async function findVideoPeople(file, range, parameters, signal) {
  const form = new FormData()
  form.append('input', JSON.stringify({
    model: 'video', count: 1, duration: range.to - range.from, video: range, parameters,
  }))
  form.append('media', file, file.name)
  return payload(await fetch(endpoint + '/video-people', { method: 'POST', body: form, signal }))
}

export async function submitMotion(input, media, mediaName) {
  const form = new FormData()
  const keyframes = (input.keyframes || []).map(({ url, ...info }) => info)
  form.append('input', JSON.stringify({ ...input, keyframes }))
  if (media) form.append('media', media, mediaName)
  for (const image of input.keyframes || []) {
    const blob = await (await fetch(image.url)).blob()
    form.append('images', blob, image.name)
  }
  return payload(await fetch(endpoint + '/' + encodeURIComponent(input.model), { method: 'POST', body: form }))
}

export async function motionJob(id, method = 'GET') {
  return payload(await fetch(endpoint + '/' + encodeURIComponent(id), { method }))
}

export async function motionResult(id, index) {
  const response = await fetch(endpoint + '/' + encodeURIComponent(id) + '/result/' + index)
  if (!response.ok) await payload(response)
  return response.text()
}
