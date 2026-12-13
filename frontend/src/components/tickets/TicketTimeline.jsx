import { formatDateTimeVietnam } from '../../utils/maintenanceUtils'
import TicketStatusBadge from './TicketStatusBadge'

/** Append-only progress of one ticket, oldest first. */
export default function TicketTimeline({ updates, currentUserId, authorLabel }) {
  if (updates.length === 0) return <p className="m-0 text-sm text-slate-500">Chưa có cập nhật tiến độ.</p>
  return (
    <ol className="m-0 flex list-none flex-col gap-0 p-0">
      {updates.map((update, index) => {
        const author = update.updatedBy === currentUserId ? 'Bạn' : (authorLabel?.(update.updatedBy) ?? 'Ban quản trị')
        const last = index === updates.length - 1
        return (
          <li key={update.id} className="relative flex gap-3 pb-4 last:pb-0">
            {!last && <span className="absolute top-4 bottom-0 left-[7px] w-px bg-slate-200" aria-hidden="true" />}
            <span className={`relative mt-1 size-[15px] shrink-0 rounded-full border-2 border-solid ${last ? 'border-(--primary) bg-(--primary-light)' : 'border-slate-300 bg-white'}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <TicketStatusBadge status={update.newStatus} />
                <span className="font-semibold text-slate-800">{author}</span>
                <time className="text-slate-500" dateTime={update.createdAt}>{formatDateTimeVietnam(update.createdAt)}</time>
              </div>
              <p className="mt-1 mb-0 text-sm whitespace-pre-line text-slate-700 wrap-anywhere">{update.comment}</p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
