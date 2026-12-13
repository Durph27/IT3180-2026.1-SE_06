import { useEffect, useId, useRef, useState } from 'react'
import { FileTextIcon, UploadIcon, XIcon } from '../Icons'
import { addFiles, FILE_INPUT_ACCEPT, formatFileSize, isPreviewableImage, MAX_FILES } from '../../utils/ticketValidation'

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** Evidence picker: click or drop up to three JPG/PNG/WEBP/PDF files, with local previews. */
export default function AttachmentPicker({ files, onChange, disabled = false }) {
  const inputId = useId()
  const hintId = useId()
  const inputRef = useRef(null)
  const [errors, setErrors] = useState([])
  const [dragging, setDragging] = useState(false)

  const [previews, setPreviews] = useState({ files: [], urls: [] })
  // Data URLs need no revoking, so StrictMode's double mount cannot leave a broken preview behind.
  useEffect(() => {
    if (typeof FileReader === 'undefined') return undefined
    let cancelled = false
    Promise.all(files.map((file) => (isPreviewableImage(file.type) ? readAsDataUrl(file) : '')))
      .then((urls) => { if (!cancelled) setPreviews({ files, urls }) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [files])
  const previewOf = (index) => (previews.files === files ? previews.urls[index] : '')

  const take = (list) => {
    const result = addFiles(files, Array.from(list ?? []))
    setErrors(result.errors)
    if (result.files.length !== files.length) onChange(result.files)
  }
  const remove = (index) => {
    setErrors([])
    onChange(files.filter((_, i) => i !== index))
    inputRef.current?.focus()
  }
  const full = files.length >= MAX_FILES

  return (
    <div className="flex flex-col gap-2">
      <span className="font-semibold text-slate-800">Ảnh / PDF minh chứng <span className="font-normal text-slate-500">(không bắt buộc)</span></span>
      <label
        htmlFor={inputId}
        className={`mb-0! flex! min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-4 text-center text-sm! transition-colors focus-within:outline-2 focus-within:outline-(--primary) ${
          disabled || full ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400!' : dragging ? 'border-(--primary) bg-(--primary-light) text-(--primary)!' : 'border-slate-300 bg-white text-slate-600! hover:border-(--primary)'
        }`}
        onDragOver={(event) => { if (disabled || full) return; event.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); if (!disabled && !full) take(event.dataTransfer?.files) }}
      >
        <UploadIcon size={22} />
        <span className="font-semibold">{full ? `Đã đủ ${MAX_FILES} file` : 'Kéo thả hoặc bấm để chọn file'}</span>
        <span id={hintId} className="text-xs text-slate-500">JPG, PNG, WEBP hoặc PDF · tối đa {MAX_FILES} file, mỗi file 5 MB</span>
        <input
          ref={inputRef}
          id={inputId}
          name="attachments"
          type="file"
          multiple
          accept={FILE_INPUT_ACCEPT}
          className="sr-only"
          disabled={disabled || full}
          aria-describedby={hintId}
          onChange={(event) => { take(event.target.files); event.target.value = '' }}
        />
      </label>

      {errors.length > 0 && (
        <ul className="m-0 list-none rounded-lg border border-solid border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert">
          {errors.map((message) => <li key={message}>{message}</li>)}
        </ul>
      )}

      {files.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="File đã chọn">
          {files.map((file, index) => (
            <li key={`${file.name}-${file.size}`} className="flex items-center gap-3 rounded-lg border border-solid border-slate-200 bg-white p-2">
              {previewOf(index)
                ? <img src={previewOf(index)} alt="" className="size-12 shrink-0 rounded-md object-cover" />
                : <span className="grid size-12 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-500" aria-hidden="true"><FileTextIcon size={20} /></span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-800">{file.name}</span>
                <span className="block text-xs text-slate-500">{formatFileSize(file.size)}</span>
              </span>
              <button type="button" className="btn btn-outline btn-sm min-h-11 min-w-11" disabled={disabled} onClick={() => remove(index)} aria-label={`Bỏ file ${file.name}`}>
                <XIcon size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
