import { useRef, useState } from 'react'
import { useModalDialog } from '../hooks/useModalDialog'
import { generateIdempotencyKey } from '../api/billing'
import { sendNotice, updateNotice } from '../api/notices'
import { apiErrorMessage } from '../api/errors'

const categories = {
  GENERAL: ['Thông báo chung', 'bg-blue-50 text-blue-800'],
  POWER: ['Cắt điện', 'bg-amber-50 text-amber-900'],
  WATER: ['Cắt nước', 'bg-cyan-50 text-cyan-900'],
  URGENT: ['Khẩn cấp', 'bg-red-100 text-red-800'],
}

export function NoticeMeta({ notice }) {
  const [label, style] = categories[notice.noticeType] ?? categories.GENERAL
  const time = notice.updatedAt ?? notice.sentAt ?? notice.createdAt
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <span className={`rounded-md px-2 py-1 font-semibold ${style}`}>{label}</span>
      {notice.updatedAt && <span className="font-semibold text-indigo-700">Đã cập nhật</span>}
      <time className="text-slate-500" dateTime={time}>
        {new Date(time).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' })}
      </time>
    </span>
  )
}

export default function NoticeDialog({ notice, draft, onClose, onSent, onEdit, readError }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [title, setTitle] = useState(draft?.title ?? '')
  const [body, setBody] = useState(draft?.body ?? '')
  const [noticeType, setType] = useState(draft?.noticeType ?? 'GENERAL')
  const unchanged = draft && title.trim() === draft.title && body.trim() === draft.body && noticeType === draft.noticeType
  const disabled = saving || !title.trim() || !body.trim() || unchanged
  const command = useRef(null)
  const ref = useModalDialog(onClose, saving)

  async function submit(event) {
    event.preventDefault()
    if (disabled) return
    const payload = { title: title.trim(), body: body.trim(), noticeType }
    const fingerprint = JSON.stringify(payload)
    if (command.current?.fingerprint !== fingerprint) {
      command.current = { fingerprint, key: generateIdempotencyKey('notice') }
    }
    setSaving(true)
    setError('')
    try {
      const result = draft
        ? await updateNotice(draft.id, { ...payload, version: draft.version }, command.current.key)
        : await sendNotice(payload, command.current.key)
      onSent(result)
    } catch (cause) {
      setError(apiErrorMessage(cause, 'Chưa xác nhận được kết quả gửi. Hãy thử lại với cùng nội dung.'))
      setSaving(false)
    }
  }

  return (
    <dialog ref={ref} className="native-modal-dialog residence-change-dialog" aria-labelledby="notice-title">
      <div className="modal-content">
        <div className="modal-header">
          <h2 id="notice-title" className="min-w-0 [overflow-wrap:anywhere]">{notice ? 'Chi tiết thông báo' : draft ? 'Sửa thông báo' : 'Gửi thông báo'}</h2>
          <button type="button" className="modal-close shrink-0" disabled={saving} onClick={onClose} aria-label="Đóng">&times;</button>
        </div>
        {notice ? (
          <div className="residence-change-form">
            <div className="modal-body flex flex-col gap-4">
              <NoticeMeta notice={notice} />
              <h3 className="text-lg font-bold text-slate-900 [overflow-wrap:anywhere]">{notice.title}</h3>
              <p className="text-sm leading-7 whitespace-pre-wrap text-slate-800 [overflow-wrap:anywhere]">{notice.body}</p>
              {readError && <p role="alert" className="alert alert-error">{readError}</p>}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose}>Đóng</button>
              {onEdit && <button type="button" className="btn btn-primary" onClick={() => onEdit(notice)}>Sửa thông báo</button>}
            </div>
          </div>
        ) : (
          <form className="residence-change-form modern-form" onSubmit={submit} aria-busy={saving}>
            <div className="modal-body flex flex-col gap-4">
              <p className="text-sm text-slate-600">{draft
                ? 'Bản cập nhật sẽ được gửi lại cho những người nhận ban đầu. Thông báo sẽ trở về trạng thái chưa đọc.'
                : 'Tất cả tài khoản cư dân đang hoạt động sẽ nhận tin ngay trong BlueMoon.'}</p>
              <div className="form-group mb-0!">
                <label htmlFor="notice-category">Loại thông báo</label>
                <select id="notice-category" className="form-control" value={noticeType} disabled={saving} onChange={event => setType(event.target.value)}>
                  {Object.entries(categories).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </div>
              <div className="form-group mb-0!">
                <label htmlFor="notice-subject">Tiêu đề</label>
                <input className="form-control" id="notice-subject" value={title} onChange={event => setTitle(event.target.value)}
                  maxLength={160} disabled={saving} required placeholder="Ví dụ: Lịch cắt nước ngày 20/12" />
              </div>
              <div className="form-group mb-0!">
                <label htmlFor="notice-body">Nội dung</label>
                <textarea className="form-control" rows={6} id="notice-body" value={body} onChange={event => setBody(event.target.value)}
                  maxLength={5000} disabled={saving} required placeholder="Nêu thời gian, khu vực ảnh hưởng và hướng dẫn cho cư dân…" />
                <span className="mt-1 block text-right text-xs text-slate-500">{body.length}/5000</span>
              </div>
              {error && <p className="alert alert-error" role="alert">{error}</p>}
            </div>
            <div className="modal-actions flex-wrap!">
              <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>Hủy</button>
              <button className="btn btn-primary" disabled={disabled}>{saving ? 'Đang gửi…' : draft ? 'Cập nhật và gửi lại' : 'Gửi đến tất cả cư dân'}</button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  )
}
