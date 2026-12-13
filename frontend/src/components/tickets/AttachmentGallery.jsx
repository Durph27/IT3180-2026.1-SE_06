import { useEffect, useState } from 'react'
import { getTicketAttachmentBlobApi, ticketErrorMessage } from '../../api/tickets'
import { DownloadIcon, FileTextIcon } from '../Icons'
import { formatFileSize, isPreviewableImage } from '../../utils/ticketValidation'

/**
 * Evidence files of one ticket. Downloads need the bearer token, so each file is fetched as a blob
 * through the shared API client and shown from an object URL revoked on unmount.
 */
export default function AttachmentGallery({ ticketId, attachments = [] }) {
  const [urls, setUrls] = useState({})
  const [error, setError] = useState('')
  const imageKey = attachments.filter((file) => isPreviewableImage(file.contentType)).map((file) => file.id).join('|')

  useEffect(() => {
    if (!imageKey) return undefined
    const controller = new AbortController()
    const created = []
    Promise.all(imageKey.split('|').map(async (id) => {
      const blob = await getTicketAttachmentBlobApi(ticketId, id, controller.signal)
      const url = URL.createObjectURL(blob)
      created.push(url)
      return [id, url]
    }))
      .then((entries) => { if (!controller.signal.aborted) setUrls(Object.fromEntries(entries)) })
      .catch((cause) => { if (!controller.signal.aborted) setError(ticketErrorMessage(cause, 'Không tải được ảnh minh chứng.')) })
    return () => {
      controller.abort()
      created.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [ticketId, imageKey])

  const save = async (file) => {
    setError('')
    try {
      const blob = await getTicketAttachmentBlobApi(ticketId, file.id)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = file.fileName
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) {
      setError(ticketErrorMessage(cause, 'Không tải được file minh chứng.'))
    }
  }

  if (attachments.length === 0) return <p className="m-0 text-sm text-slate-500">Không có file minh chứng.</p>

  return (
    <div className="flex flex-col gap-2">
      {error && <p className="alert alert-error mb-0!" role="alert">{error}</p>}
      <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3" aria-label="File minh chứng">
        {attachments.map((file) => (
          <li key={file.id} className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-solid border-slate-200 bg-white">
            {isPreviewableImage(file.contentType) ? (
              urls[file.id]
                ? <img src={urls[file.id]} alt={file.fileName} className="block aspect-[4/3] w-full bg-slate-100 object-contain" />
                : <span className="block aspect-[4/3] animate-pulse bg-slate-100" aria-label="Đang tải ảnh" />
            ) : (
              <span className="grid aspect-[4/3] place-items-center bg-slate-50 text-slate-500" aria-hidden="true"><FileTextIcon size={32} /></span>
            )}
            <div className="flex items-center gap-2 p-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-slate-800" title={file.fileName}>{file.fileName}</span>
                <span className="block text-xs text-slate-500">{formatFileSize(file.sizeBytes)}</span>
              </span>
              <button type="button" className="btn btn-outline btn-sm min-h-11 min-w-11" onClick={() => save(file)} aria-label={`Tải về ${file.fileName}`}>
                <DownloadIcon size={16} />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
