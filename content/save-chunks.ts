import { getBase64Payload } from '../lib/base64'

const CHUNK_SIZE = 1024 * 1024

export async function blobToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onloadend = () => resolve(getBase64Payload(String(reader.result || '')))
    reader.readAsDataURL(blob)
  })
}

/**
 * The file as the app takes it: on Android in pieces, as a long video in one string would need
 * several times its size in memory, and elsewhere whole.
 */
export async function handOverBlob(blob: Blob): Promise<{ fileId: string } | { content: string }> {
  if (!window.NoraI?.saveChunk) return { content: await blobToBase64(blob) }
  const fileId = `${Date.now()}-${Math.random()}`
  let start = 0
  do {
    const chunk = await blobToBase64(blob.slice(start, start + CHUNK_SIZE))
    if (!window.NoraI.saveChunk(fileId, chunk)) throw new Error('The file could not be stored')
    start += CHUNK_SIZE
  } while (start < blob.size)
  return { fileId }
}
