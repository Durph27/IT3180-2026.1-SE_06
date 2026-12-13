import { useCallback, useEffect, useId, useState } from 'react'
import { addTicketUpdateApi, getTicketApi, getTicketUpdatesApi, ticketErrorMessage } from '../../api/tickets'
import { useAuth } from '../../hooks/useAuth'
import { useModalDialog } from '../../hooks/useModalDialog'
import { formatDateTimeVietnam } from '../../utils/maintenanceUtils'
import { allowedTransitions, categoryLabel, COMMENT_MAX, isFinalStatus, rejectionReason } from '../../utils/ticketValidation'
import AttachmentGallery from './AttachmentGallery'
import TicketStatusBadge from './TicketStatusBadge'
import TicketTimeline from './TicketTimeline'

/** A resident's view of one ticket: content, evidence, progress, comments and closing a resolved ticket. */
export default function TicketDetailModal({ ticketId, placeLabel = '', onClose, onChanged }) {
  const { user } = useAuth()
  const [ticket, setTicket] = useState(null)
  const [updates, setUpdates] = useState([])
  const [loadError, setLoadError] = useState('')
  const [comment, setComment] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [version, setVersion] = useState(0)
  const dialogRef = useModalDialog(onClose, saving)
  const titleId = useId()
  const commentId = useId()

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([getTicketApi(ticketId, controller.signal), getTicketUpdatesApi(ticketId, controller.signal)])
      .then(([row, history]) => {
        if (controller.signal.aborted) return
        setTicket(row)
        setUpdates(history)
        setLoadError('')
      })
      .catch((cause) => { if (!controller.signal.aborted) setLoadError(ticketErrorMessage(cause, 'Không tải được phản ánh.')) })
    return () => controller.abort()
  }, [ticketId, version])

  const send = useCallback(async (newStatus, fallbackComment = '') => {
    const text = comment.trim() || fallbackComment
    if (!text) {
      setError('Vui lòng nhập nội dung bình luận.')
      dialogRef.current?.querySelector('[name="comment"]')?.focus()
      return
    }
    setSaving(true)
    setError('')
    try {
      await addTicketUpdateApi(ticketId, { newStatus, comment: text })
      setComment('')
      setVersion((value) => value + 1)
      onChanged?.(newStatus === ticket.status ? 'Đã gửi bình luận.' : 'Đã xác nhận phản ánh được giải quyết.')
    } catch (cause) {
      setError(ticketErrorMessage(cause))
    } finally {
      setSaving(false)
    }
  }, [comment, dialogRef, onChanged, ticket, ticketId])

  const moves = ticket ? allowedTransitions(ticket.status, { isHandler: false }) : []
  const reason = ticket?.status === 'REJECTED' ? rejectionReason(updates) : ''

  return (
    <dialog ref={dialogRef} className="native-modal-dialog residence-change-dialog" aria-labelledby={titleId}>
      <div className="modal-content">
        <div className="modal-header">
          <h2 id={titleId}>{ticket ? ticket.title : 'Chi tiết phản ánh'}</h2>
          <button type="button" className="modal-close" disabled={saving} onClick={onClose} aria-label="Đóng hộp thoại">&times;</button>
        </div>
        <div className="residence-change-form">
          <div className="modal-body flex flex-col gap-5">
            {loadError && <p className="alert alert-error mb-0!" role="alert">{loadError}</p>}
            {!ticket && !loadError && <p role="status" className="m-0 text-slate-500">Đang tải phản ánh…</p>}
            {ticket && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                  <TicketStatusBadge status={ticket.status} />
                  <span className="font-semibold text-slate-700">{categoryLabel(ticket.category)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Gửi lúc {formatDateTimeVietnam(ticket.createdAt)}</span>
                  {placeLabel && <><span aria-hidden="true">·</span><span>{placeLabel}</span></>}
                </div>

                {reason && (
                  <div className="rounded-lg border border-solid border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                    <strong className="block">Lý do từ chối</strong>
                    <span className="whitespace-pre-line wrap-anywhere">{reason}</span>
                  </div>
                )}

                <section aria-labelledby={`${titleId}-content`}>
                  <h3 id={`${titleId}-content`} className="mt-0 mb-1.5 text-sm font-bold text-slate-800">Nội dung</h3>
                  <p className="m-0 text-sm whitespace-pre-line text-slate-700 wrap-anywhere">{ticket.description}</p>
                </section>

                <section aria-labelledby={`${titleId}-files`}>
                  <h3 id={`${titleId}-files`} className="mt-0 mb-1.5 text-sm font-bold text-slate-800">Minh chứng</h3>
                  <AttachmentGallery ticketId={ticket.id} attachments={ticket.attachments} />
                </section>

                <section aria-labelledby={`${titleId}-progress`}>
                  <h3 id={`${titleId}-progress`} className="mt-0 mb-2 text-sm font-bold text-slate-800">Tiến độ xử lý</h3>
                  <TicketTimeline updates={updates} currentUserId={user?.id} />
                </section>

                {!isFinalStatus(ticket.status) && (
                  <div className="modern-form">
                    {error && <p className="alert alert-error mb-3!" role="alert">{error}</p>}
                    <div className="form-group mb-0!">
                      <label htmlFor={commentId}>{moves.length ? 'Bình luận hoặc ghi chú khi xác nhận' : 'Bổ sung thông tin cho Ban quản trị'}</label>
                      <textarea
                        id={commentId}
                        name="comment"
                        className="form-control"
                        rows={3}
                        maxLength={COMMENT_MAX}
                        value={comment}
                        onChange={(event) => { setComment(event.target.value); if (error) setError('') }}
                        disabled={saving}
                        placeholder="Nhập nội dung…"
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          <div className="modal-actions flex-wrap!">
            <button type="button" className="btn btn-outline" disabled={saving} onClick={onClose}>Đóng</button>
            {ticket && !isFinalStatus(ticket.status) && (
              <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => send(ticket.status)}>
                {saving ? 'Đang gửi…' : 'Gửi bình luận'}
              </button>
            )}
            {moves.map((move) => (
              <button key={move.to} type="button" className="btn btn-success max-sm:basis-full!" disabled={saving} onClick={() => send(move.to, move.defaultComment)}>
                {move.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </dialog>
  )
}
