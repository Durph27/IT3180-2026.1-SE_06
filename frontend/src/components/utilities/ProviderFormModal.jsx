import { useId, useState } from 'react'
import { createProviderApi } from '../../api/utilities'
import { apiErrorMessage } from '../../api/errors'
import { useModalDialog } from '../../hooks/useModalDialog'
import { providerCodeFromName, SERVICE_TYPES } from '../../utils/utilityUtils'

/** A provider whose bills the building collects: name and kind of service; the code is derived. */
export default function ProviderFormModal({ providers = [], onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', serviceType: 'ELECTRICITY', contact: '' })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dialogRef = useModalDialog(onClose, saving)
  const titleId = useId()
  const ids = { name: useId(), contact: useId() }

  const update = (name, value) => {
    setForm((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }

  const submit = async (event) => {
    event.preventDefault()
    if (saving) return
    const name = form.name.trim().replace(/\s+/g, ' ')
    const next = {}
    if (!name) next.name = 'Nhập tên nhà cung cấp.'
    else if (name.length > 160) next.name = 'Tên dài quá 160 ký tự.'
    else if (providers.some((row) => row.name.toLowerCase() === name.toLowerCase())) next.name = 'Đã có nhà cung cấp cùng tên.'
    setErrors(next)
    setError('')
    if (next.name) {
      dialogRef.current?.querySelector('[name="name"]')?.focus()
      return
    }
    setSaving(true)
    try {
      const saved = await createProviderApi({
        code: providerCodeFromName(name, providers.map((row) => row.code)),
        name,
        serviceType: form.serviceType,
        contact: form.contact.trim() || null,
      })
      onSaved(saved)
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err, 'Không thêm được nhà cung cấp.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="native-modal-dialog residence-change-dialog" aria-labelledby={titleId}>
      <div className="modal-content">
        <div className="modal-header">
          <h2 id={titleId}>Thêm nhà cung cấp</h2>
          <button type="button" className="modal-close" disabled={saving} onClick={onClose} aria-label="Đóng hộp thoại">&times;</button>
        </div>
        <form onSubmit={submit} className="residence-change-form modern-form" aria-busy={saving} noValidate>
          <div className="modal-body">
            {error && <p className="alert alert-error" role="alert"><span>{error}</span></p>}
            <div className="form-group">
              <label htmlFor={ids.name}>Tên nhà cung cấp <span aria-hidden="true">*</span></label>
              <input
                id={ids.name}
                name="name"
                className="form-control"
                value={form.name}
                maxLength={160}
                placeholder="VD: Điện lực Hà Nội"
                onChange={(event) => update('name', event.target.value)}
                disabled={saving}
                required
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? `${ids.name}-error` : undefined}
              />
              {errors.name && <span id={`${ids.name}-error`} className="field-hint text-danger">{errors.name}</span>}
            </div>
            <fieldset className="form-group m-0 border-0 p-0">
              <legend className="p-0 text-[0.85rem] font-semibold text-slate-700">Dịch vụ</legend>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {SERVICE_TYPES.map((option) => (
                  <label key={option.value} className={`mb-0! flex! cursor-pointer items-center gap-2 rounded-lg border border-solid px-3 py-2 font-normal! ${form.serviceType === option.value ? 'border-(--primary) bg-(--primary-light)' : 'border-slate-200'}`}>
                    <input type="radio" name="serviceType" value={option.value} checked={form.serviceType === option.value} onChange={() => update('serviceType', option.value)} disabled={saving} />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="form-group">
              <label htmlFor={ids.contact}>Liên hệ</label>
              <input
                id={ids.contact}
                name="contact"
                className="form-control"
                value={form.contact}
                placeholder="Tổng đài, email hoặc người phụ trách"
                onChange={(event) => update('contact', event.target.value)}
                disabled={saving}
              />
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" disabled={saving} onClick={onClose}>Hủy</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang lưu…' : 'Thêm'}</button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
