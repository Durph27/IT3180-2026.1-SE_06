import { useId, useState } from 'react'
import { createTicketApi, ticketErrorMessage } from '../../api/tickets'
import { useModalDialog } from '../../hooks/useModalDialog'
import {
  DESCRIPTION_MAX,
  filesToAttachments,
  TICKET_CATEGORIES,
  TITLE_MAX,
  validateTicketForm,
} from '../../utils/ticketValidation'
import AttachmentPicker from './AttachmentPicker'

/**
 * One form for every resident request: incidents and service issues (US17) as well as
 * "Báo sai" corrections of household data (US04), which open it with DATA_CORRECTION preselected.
 */
export default function TicketFormModal({
  households,
  initialHouseholdId,
  initialCategory = 'INCIDENT',
  initialTitle = '',
  contextNote = '',
  onClose,
  onCreated,
}) {
  const [form, setForm] = useState({
    householdId: initialHouseholdId ?? households[0]?.id ?? '',
    category: initialCategory,
    title: initialTitle,
    description: '',
  })
  const [files, setFiles] = useState([])
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dialogRef = useModalDialog(onClose, saving)
  const titleId = useId()
  const ids = { household: useId(), title: useId(), description: useId() }
  const household = households.find((item) => item.id === form.householdId)

  const update = (name, value) => {
    setForm((current) => ({ ...current, [name]: value }))
    if (errors[name]) setErrors((current) => ({ ...current, [name]: '' }))
  }

  const submit = async (event) => {
    event.preventDefault()
    if (saving) return
    const problems = validateTicketForm(form)
    setErrors(problems)
    const first = Object.keys(problems)[0]
    if (first) {
      dialogRef.current?.querySelector(`[name="${first}"]`)?.focus()
      return
    }
    setSaving(true)
    setError('')
    try {
      const attachments = await filesToAttachments(files)
      const ticket = await createTicketApi({ ...form, attachments })
      onCreated?.(ticket)
      onClose()
    } catch (cause) {
      setError(ticketErrorMessage(cause, 'Không gửi được phản ánh. Vui lòng thử lại.'))
    } finally {
      setSaving(false)
    }
  }

  const fieldError = (name, id) => errors[name] && <span id={`${id}-error`} className="field-hint text-danger">{errors[name]}</span>

  return (
    <dialog ref={dialogRef} className="native-modal-dialog residence-change-dialog" aria-labelledby={titleId}>
      <div className="modal-content">
        <div className="modal-header">
          <h2 id={titleId}>{initialCategory === 'DATA_CORRECTION' ? 'Báo sai sót thông tin' : 'Gửi phản ánh'}</h2>
          <button type="button" className="modal-close" disabled={saving} onClick={onClose} aria-label="Đóng hộp thoại">&times;</button>
        </div>
        <form onSubmit={submit} className="residence-change-form modern-form" aria-busy={saving} noValidate>
          <div className="modal-body flex flex-col gap-4">
            {error && <p className="alert alert-error mb-0!" role="alert"><span>{error}</span></p>}
            {contextNote && <p className="alert alert-info mb-0!">{contextNote}</p>}

            <fieldset className="m-0 min-w-0 border-0 p-0" aria-invalid={Boolean(errors.category)}>
              <legend className="mb-2 p-0 font-semibold text-slate-800">Loại phản ánh</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {TICKET_CATEGORIES.map((category) => (
                  <label
                    key={category.value}
                    className={`mb-0! flex! min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-solid px-3 text-sm! font-medium! ${
                      form.category === category.value ? 'border-(--primary) bg-(--primary-light) text-(--primary-active)!' : 'border-slate-200 bg-white text-slate-700!'
                    }`}
                  >
                    <input
                      type="radio"
                      name="category"
                      value={category.value}
                      checked={form.category === category.value}
                      onChange={() => update('category', category.value)}
                      disabled={saving}
                    />
                    {category.label}
                  </label>
                ))}
              </div>
              {errors.category && <span className="field-hint text-danger">{errors.category}</span>}
            </fieldset>

            {households.length > 1 && (
              <div className="form-group mb-0!">
                <label htmlFor={ids.household}>Căn hộ</label>
                <select id={ids.household} name="householdId" className="form-control" value={form.householdId} onChange={(event) => update('householdId', event.target.value)} disabled={saving}>
                  {households.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </div>
            )}

            <div className="form-group mb-0!">
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor={ids.title} className="mb-1.5!">Tiêu đề</label>
                <span className="text-xs text-slate-500 tabular-nums" aria-hidden="true">{form.title.length}/{TITLE_MAX}</span>
              </div>
              <input
                id={ids.title}
                name="title"
                className="form-control"
                maxLength={TITLE_MAX}
                value={form.title}
                onChange={(event) => update('title', event.target.value)}
                disabled={saving}
                required
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? `${ids.title}-error` : undefined}
                placeholder="Ví dụ: Thang máy B kêu to khi lên tầng 12"
              />
              {fieldError('title', ids.title)}
            </div>

            <div className="form-group mb-0!">
              <label htmlFor={ids.description}>Nội dung</label>
              <textarea
                id={ids.description}
                name="description"
                className="form-control"
                rows={4}
                maxLength={DESCRIPTION_MAX}
                value={form.description}
                onChange={(event) => update('description', event.target.value)}
                disabled={saving}
                required
                aria-invalid={Boolean(errors.description)}
                aria-describedby={errors.description ? `${ids.description}-error` : undefined}
                placeholder={form.category === 'DATA_CORRECTION'
                  ? 'Sai ở nhân khẩu nào, thông tin nào, và thông tin đúng là gì? Ví dụ: Lê Văn Cường, ngày sinh đúng là 15/07/1998.'
                  : 'Mô tả vị trí, thời điểm và tình trạng bạn gặp phải.'}
              />
              {fieldError('description', ids.description)}
            </div>

            <AttachmentPicker files={files} onChange={setFiles} disabled={saving} />

            <p className="m-0 text-sm text-slate-500">
              Gửi cho: <strong className="text-slate-700">Ban quản trị</strong>{household?.label ? ` · ${household.label}` : ''}
            </p>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" disabled={saving} onClick={onClose}>Hủy</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang gửi…' : 'Gửi phản ánh'}</button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
