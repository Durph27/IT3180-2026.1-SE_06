import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router'
import { addTicketUpdateApi, assignTicketApi, getTicketApi, getTicketUpdatesApi, ticketErrorMessage } from '../../api/tickets'
import { getHouseholdApi } from '../../api/households'
import { useAuth } from '../../hooks/useAuth'
import { useModalDialog } from '../../hooks/useModalDialog'
import { ROUTES } from '../../routes'
import { formatDateTimeVietnam } from '../../utils/maintenanceUtils'
import { allowedTransitions, categoryLabel, COMMENT_MAX, isFinalStatus, rejectionReason, transitionNotice } from '../../utils/ticketValidation'
import AttachmentGallery from './AttachmentGallery'
import RejectTicketModal from './RejectTicketModal'
import TicketStatusBadge from './TicketStatusBadge'
import TicketTimeline from './TicketTimeline'

const BUTTON = { primary: 'btn-primary', success: 'btn-success', danger: 'btn-danger', outline: 'btn-outline' }

/**
 * The board's view of one ticket: who sent it and from where, evidence, assignment, progress,
 * and the status moves TicketService allows. Data corrections link to the household's residents,
 * where the board fixes the record through the usual resident form.
 */
export default function TicketHandleModal({ ticketId, placeLabel = '', staff, onClose, onChanged }) {
  const { user, hasPermission } = useAuth()
  const [ticket, setTicket] = useState(null)
  const [updates, setUpdates] = useState([])
  const [householdCode, setHouseholdCode] = useState('')
  const [loadError, setLoadError] = useState('')
  const [comment, setComment] = useState('')
  const [assignee, setAssignee] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [version, setVersion] = useState(0)
  const dialogRef = useModalDialog(onClose, saving || rejecting)
  const titleId = useId()
  const commentId = useId()
  const assigneeId = useId()

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    Promise.all([getTicketApi(ticketId, signal), getTicketUpdatesApi(ticketId, signal)])
      .then(([row, history]) => {
        if (signal.aborted) return
        setTicket(row)
        setUpdates(history)
        setAssignee(null)
        setLoadError('')
        // The household code is a nice-to-have: a failure here leaves "—" instead of an error.
        getHouseholdApi(row.householdId, signal)
          .then((household) => { if (!signal.aborted) setHouseholdCode(household.code ?? '') })
          .catch(() => {})
      })
      .catch((cause) => { if (!signal.aborted) setLoadError(ticketErrorMessage(cause, 'Không tải được phản ánh.')) })
    return () => controller.abort()
  }, [ticketId, version])

  const nameOf = (id) => staff.names.get(id)
  const reload = (message) => {
    setVersion((value) => value + 1)
    onChanged?.(message)
  }

  const send = async (newStatus, { fallback = '', requiresReason = false } = {}) => {
    const text = comment.trim() || (requiresReason ? '' : fallback)
    if (!text) {
      setError(requiresReason ? 'Vui lòng ghi lý do vào ô ghi chú trước khi mở lại.' : 'Vui lòng nhập nội dung ghi chú.')
      dialogRef.current?.querySelector('[name="comment"]')?.focus()
      return
    }
    setSaving(true)
    setError('')
    try {
      await addTicketUpdateApi(ticketId, { newStatus, comment: text })
      setComment('')
      reload(newStatus === ticket.status ? 'Đã gửi ghi chú cho cư dân.' : transitionNotice(ticket.status, newStatus))
    } catch (cause) {
      setError(ticketErrorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  const assign = async (userId) => {
    setSaving(true)
    setError('')
    try {
      await assignTicketApi(ticketId, userId || null)
      const who = userId === user?.id ? 'bạn' : nameOf(userId)
      reload(userId ? `Đã phân công phản ánh cho ${who || 'người xử lý'}.` : 'Đã gỡ phân công.')
    } catch (cause) {
      setError(ticketErrorMessage(cause, 'Không phân công được phản ánh.'))
    } finally {
      setSaving(false)
    }
  }

  const canHandle = hasPermission('ticket.handle')
  const canAssign = hasPermission('ticket.assign')
  const final = ticket ? isFinalStatus(ticket.status) : true
  const moves = ticket && canHandle ? allowedTransitions(ticket.status, { isHandler: true }) : []
  const reason = ticket?.status === 'REJECTED' ? rejectionReason(updates) : ''
  const selectedAssignee = assignee ?? ticket?.assignedTo ?? ''
  // The current assignee stays selectable even if the account no longer holds the board role.
  const handlerOptions = ticket?.assignedTo && !staff.handlers.some((item) => item.id === ticket.assignedTo)
    ? [...staff.handlers, { id: ticket.assignedTo, displayName: nameOf(ticket.assignedTo) || 'Người xử lý hiện tại' }]
    : staff.handlers
  const sender = ticket ? nameOf(ticket.createdBy) || 'Cư dân' : ''
  const authorLabel = (id) => (id === ticket?.createdBy ? `Cư dân · ${sender}` : nameOf(id) || 'Ban quản trị')

  return (
    <>
      <dialog ref={dialogRef} className="native-modal-dialog residence-change-dialog" aria-labelledby={titleId}>
        <div className="modal-content">
          <div className="modal-header">
            <h2 id={titleId} className="wrap-anywhere">{ticket ? ticket.title : 'Xử lý phản ánh'}</h2>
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
                  </div>

                  <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-3 rounded-lg border border-solid border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-3">
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-slate-500 uppercase">Căn hộ</dt>
                      <dd className="m-0 font-semibold text-slate-900">{placeLabel || '—'}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-slate-500 uppercase">Mã hộ</dt>
                      <dd className="m-0 font-semibold text-slate-900">{householdCode || '—'}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-slate-500 uppercase">Người gửi</dt>
                      <dd className="m-0 font-semibold text-slate-900 wrap-anywhere">{sender}</dd>
                    </div>
                  </dl>

                  {ticket.category === 'DATA_CORRECTION' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-solid border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      <span className="min-w-0 flex-[1_1_240px]">Kiểm tra giấy tờ, sửa hồ sơ ở trang Nhân khẩu rồi bấm “Đã giải quyết”.</span>
                      <Link to={`${ROUTES.residents}?ho=${encodeURIComponent(ticket.householdId)}`} className="btn btn-outline btn-sm min-h-11 flex! items-center">
                        Mở hồ sơ nhân khẩu
                      </Link>
                    </div>
                  )}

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

                  {canAssign && !final && (
                    <section aria-labelledby={`${titleId}-assign`} className="modern-form">
                      <h3 id={`${titleId}-assign`} className="mt-0 mb-1.5 text-sm font-bold text-slate-800">Người xử lý</h3>
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-0 flex-[1_1_220px]">
                          <label htmlFor={assigneeId} className="sr-only">Chọn người xử lý</label>
                          <select id={assigneeId} name="assignee" className="form-control min-h-11 w-full" value={selectedAssignee} disabled={saving} onChange={(event) => setAssignee(event.target.value)}>
                            <option value="">Chưa phân công</option>
                            {handlerOptions.map((item) => <option key={item.id} value={item.id}>{item.id === user?.id ? `${item.displayName} (bạn)` : item.displayName}</option>)}
                          </select>
                        </div>
                        {selectedAssignee !== (ticket.assignedTo ?? '') && (
                          <button type="button" className="btn btn-primary min-h-11" disabled={saving} onClick={() => assign(selectedAssignee)}>Lưu phân công</button>
                        )}
                        {canHandle && ticket.assignedTo !== user?.id && (
                          <button type="button" className="btn btn-outline min-h-11" disabled={saving} onClick={() => assign(user.id)}>Giao cho tôi</button>
                        )}
                      </div>
                      {ticket.status === 'OPEN' && <p className="mt-1.5 mb-0 text-xs text-slate-500">Phân công phản ánh đang chờ duyệt sẽ chuyển nó sang “Đang xử lý”.</p>}
                    </section>
                  )}
                  {final && ticket.assignedTo && (
                    <p className="m-0 text-sm text-slate-600">Người xử lý: <strong className="text-slate-900">{nameOf(ticket.assignedTo) || '—'}</strong></p>
                  )}

                  <section aria-labelledby={`${titleId}-progress`}>
                    <h3 id={`${titleId}-progress`} className="mt-0 mb-2 text-sm font-bold text-slate-800">Tiến độ xử lý</h3>
                    <TicketTimeline updates={updates} currentUserId={user?.id} authorLabel={authorLabel} />
                  </section>

                  {!final && (
                    <div className="modern-form">
                      {error && <p className="alert alert-error mb-3!" role="alert">{error}</p>}
                      <div className="form-group mb-0!">
                        <label htmlFor={commentId}>Ghi chú gửi cư dân</label>
                        <textarea
                          id={commentId}
                          name="comment"
                          className="form-control"
                          rows={3}
                          maxLength={COMMENT_MAX}
                          value={comment}
                          onChange={(event) => { setComment(event.target.value); if (error) setError('') }}
                          disabled={saving}
                          placeholder="Ví dụ: Kỹ thuật sẽ kiểm tra trong chiều nay. Để trống sẽ dùng ghi chú mặc định khi chuyển trạng thái."
                        />
                      </div>
                    </div>
                  )}
                  {final && error && <p className="alert alert-error mb-0!" role="alert">{error}</p>}
                </>
              )}
            </div>
            <div className="modal-actions flex-wrap!">
              <button type="button" className="btn btn-outline" disabled={saving} onClick={onClose}>Đóng</button>
              {ticket && !final && (
                <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => send(ticket.status)}>Gửi ghi chú</button>
              )}
              {moves.map((move) => (
                <button
                  key={move.to}
                  type="button"
                  className={`btn ${BUTTON[move.variant] ?? 'btn-outline'} max-sm:basis-[40%]!`}
                  disabled={saving}
                  onClick={() => (move.to === 'REJECTED'
                    ? setRejecting(true)
                    : send(move.to, { fallback: move.defaultComment, requiresReason: move.requiresReason }))}
                >
                  {move.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </dialog>
      {rejecting && ticket && (
        <RejectTicketModal
          ticket={ticket}
          placeLabel={placeLabel}
          onClose={() => setRejecting(false)}
          onRejected={() => reload(transitionNotice(ticket.status, 'REJECTED'))}
        />
      )}
    </>
  )
}
