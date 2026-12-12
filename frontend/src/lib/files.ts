import type { FilePayload } from './ai'

export const MAX_FILE_BYTES = 8 * 1024 * 1024
export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.txt,.md'

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  txt: 'text/plain',
  md: 'text/markdown',
}

export async function readAttachment(file: File): Promise<FilePayload> {
  const mime = MIME_BY_EXT[file.name.split('.').pop()?.toLowerCase() ?? '']
  if (!mime) throw new Error('Use a PDF, PNG, JPG, WebP, TXT or Markdown file.')
  if (file.size > MAX_FILE_BYTES) throw new Error('Files can be up to 8 MB.')
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error('Could not read the file.'))
    r.readAsDataURL(file)
  })
  return { name: file.name, mime_type: mime, data: dataUrl.slice(dataUrl.indexOf(',') + 1) }
}
