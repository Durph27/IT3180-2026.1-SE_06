import { useMemo, useState } from 'react'
import { todayInVietnam } from '../../residents/validation'
import { formatDateVn } from '../../utils/residentDirectoryUtils'
import { customerKey } from '../../utils/utilityUtils'
import StatCard from '../StatCard'
import StatusBadge from '../StatusBadge'
import Pagination from '../Pagination'
import SubscriptionFormModal from './SubscriptionFormModal'
import { PlusIcon } from '../Icons'

const PAGE_SIZE = 20
const activeOn = (row, date) => row.validFrom <= date && (!row.validTo || row.validTo > date)

/** Which apartment each of the provider's customer codes belongs to, over time. */
export default function SubscriptionsTab({ provider, context, canWrite, onSaved }) {
  const today = todayInVietnam()
  const [query, setQuery] = useState('')
  const [showEnded, setShowEnded] = useState(false)
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState(null) // { mode: 'add' } | { mode: 'end', subscription }

  const all = useMemo(() => context.subscriptions
    .filter((row) => row.providerId === provider.id)
    .map((row) => ({ ...row, place: context.placeOf(row), current: activeOn(row, today) || row.validFrom > today }))
    .sort((a, b) => a.place.localeCompare(b.place, 'vi') || b.validFrom.localeCompare(a.validFrom)), [context, provider.id, today])
  const households = useMemo(() => new Map(context.households.map((row) => [row.id, row])), [context.households])
  const withoutCode = useMemo(() => {
    const covered = new Set(all.filter((row) => activeOn(row, today)).map((row) => row.occupancyId))
    return context.occupancies.filter((row) => activeOn(row, today) && !households.get(row.householdId)?.closedAt && !covered.has(row.id)).length
  }, [all, context.occupancies, households, today])

  const term = query.trim().toLowerCase()
  const rows = all.filter((row) => (showEnded || row.current)
    && (!term || row.place.toLowerCase().includes(term) || customerKey(row.customerCode).includes(customerKey(term))))
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages - 1)
  const pageRows = rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
  const columns = canWrite ? 5 : 4

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Mã đang dùng" value={all.filter((row) => activeOn(row, today)).length} />
        <StatCard label="Căn đang ở chưa có mã" value={withoutCode} tone={withoutCode > 0 ? 'warning' : 'default'} />
      </div>

      <div className="table-card">
        <div className="flex flex-wrap items-end justify-between gap-3 px-6 pt-5 pb-3">
          <div className="flex min-w-0 flex-[1_1_320px] flex-wrap items-end gap-3">
            <div className="min-w-0 flex-[1_1_220px]">
              <label htmlFor="subscription-search" className="mb-1.5 block font-semibold">Tìm mã khách hàng hoặc căn hộ</label>
              <input id="subscription-search" type="search" className="form-control block min-h-11 w-full" placeholder="VD: PD0100, B1-0102"
                value={query} onChange={(event) => { setQuery(event.target.value); setPage(0) }} autoComplete="off" spellCheck={false} />
            </div>
            <label className="mb-0! flex! min-h-11 cursor-pointer items-center gap-2 font-normal!">
              <input type="checkbox" checked={showEnded} onChange={(event) => { setShowEnded(event.target.checked); setPage(0) }} />
              Hiện mã đã kết thúc
            </label>
          </div>
          {canWrite && (
            <button type="button" className="btn btn-primary min-h-11" onClick={() => setEditing({ mode: 'add' })}>
              <PlusIcon size={16} />
              <span>Gắn mã khách hàng</span>
            </button>
          )}
        </div>
        <div tabIndex={0} role="region" aria-label={`Mã khách hàng ${provider.name}`} className="table-wrapper">
          <table className="modern-table">
            <thead>
              <tr>
                <th scope="col">Căn hộ · Hộ</th>
                <th scope="col">Mã khách hàng</th>
                <th scope="col">Hiệu lực</th>
                <th scope="col">Trạng thái</th>
                {canWrite && <th scope="col" className="text-right!">Thao tác</th>}
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={columns} className="empty-table-cell">
                    <div className="empty-state-box">
                      <p className="font-semibold text-slate-900">{term ? 'Không có mã khớp tìm kiếm' : `Chưa có mã khách hàng ${provider.name}`}</p>
                      {!term && canWrite && <p>Bấm “Gắn mã khách hàng” để ghép mã in trên hóa đơn với căn hộ.</p>}
                    </div>
                  </td>
                </tr>
              ) : pageRows.map((row) => {
                const open = activeOn(row, today) && (!row.validTo)
                const ending = activeOn(row, today) && row.validTo
                return (
                  <tr key={row.id}>
                    <th scope="row" className="row-header-th normal-case! tracking-normal! text-sm! font-semibold! text-slate-900!">{row.place}</th>
                    <td data-label="Mã khách hàng" className="font-mono text-[13px] font-semibold">{row.customerCode}</td>
                    <td data-label="Hiệu lực" className="whitespace-nowrap">
                      Từ {formatDateVn(row.validFrom)}
                      {row.validTo && <span className="block text-xs text-slate-500">đến {formatDateVn(row.validTo)}</span>}
                    </td>
                    <td data-label="Trạng thái">
                      <StatusBadge tone={open ? 'success' : ending ? 'warning' : row.validFrom > today ? 'info' : 'neutral'}>
                        {open ? 'Đang dùng' : ending ? `Kết thúc từ ${formatDateVn(row.validTo)}` : row.validFrom > today ? 'Sắp áp dụng' : 'Đã kết thúc'}
                      </StatusBadge>
                    </td>
                    {canWrite && (
                      <td data-label="Thao tác" className="text-right!">
                        {row.current && (
                          <button type="button" className="btn btn-outline btn-sm min-h-11" onClick={() => setEditing({ mode: 'end', subscription: row })} aria-label={`Kết thúc mã ${row.customerCode}`}>
                            Kết thúc
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Pagination page={currentPage} totalPages={totalPages} totalElements={rows.length} unit="mã" onPageChange={setPage} />
      </div>

      {editing && (
        <SubscriptionFormModal
          mode={editing.mode}
          provider={provider}
          subscription={editing.subscription}
          context={context}
          onClose={() => setEditing(null)}
          onSaved={onSaved}
        />
      )}
    </>
  )
}
