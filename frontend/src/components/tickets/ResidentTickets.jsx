import { useEffect, useMemo, useState } from 'react'
import { getAllTicketsApi, ticketErrorMessage } from '../../api/tickets'
import { useAuth } from '../../hooks/useAuth'
import { placeOptionLabel, useHouseholdPlaces } from '../../hooks/useHouseholdPlaces'
import { formatDateTimeVietnam } from '../../utils/maintenanceUtils'
import { categoryLabel, countByStatus, filterTickets, TICKET_CATEGORIES, TICKET_STATUS_ORDER, TICKET_STATUSES } from '../../utils/ticketValidation'
import FilterBar, { FilterField } from '../FilterBar'
import { CheckCircleIcon, MessageSquareIcon, PaperclipIcon, PlusIcon, RefreshIcon } from '../Icons'
import PageHeader from '../PageHeader'
import Pagination from '../Pagination'
import StatCard from '../StatCard'
import TicketDetailModal from './TicketDetailModal'
import TicketFormModal from './TicketFormModal'
import TicketStatusBadge from './TicketStatusBadge'

const PAGE_SIZE = 10

/** "Phản ánh của tôi": the tickets of the resident's households and their progress. */
export default function ResidentTickets({ initialNotice = '' }) {
  const { householdIds, hasPermission } = useAuth()
  const places = useHouseholdPlaces(householdIds)
  const households = householdIds.map((id, index) => ({ id, label: placeOptionLabel(places, id, index, householdIds.length) }))
  const canCreate = householdIds.some((householdId) => hasPermission('ticket.write', { householdId }))

  const [tickets, setTickets] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(initialNotice)
  const [version, setVersion] = useState(0)
  const [filters, setFilters] = useState({ status: '', category: '' })
  const [page, setPage] = useState(0)
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    getAllTicketsApi({}, controller.signal)
      .then((rows) => { if (!controller.signal.aborted) { setTickets(rows); setError('') } })
      .catch((cause) => {
        if (controller.signal.aborted) return
        setTickets([])
        setError(ticketErrorMessage(cause, 'Không tải được danh sách phản ánh.'))
      })
    return () => controller.abort()
  }, [version])

  const counts = useMemo(() => countByStatus(tickets ?? []), [tickets])
  const filtered = useMemo(() => filterTickets(tickets ?? [], filters), [tickets, filters])
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages - 1)
  const shown = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
  const loading = tickets === null
  const placeOf = (householdId) => (places[householdId] ? `Căn ${places[householdId]}` : '')
  const setFilter = (name, value) => { setFilters((current) => ({ ...current, [name]: value })); setPage(0) }
  const refresh = (message) => { if (message) setNotice(message); setVersion((value) => value + 1) }

  return (
    <div className="user-management-container">
      <PageHeader
        title="Phản ánh của tôi"
        description="Gửi sự cố, góp ý dịch vụ hoặc báo sai sót thông tin cho Ban quản trị và theo dõi tiến độ xử lý."
        actions={(
          <>
            <button type="button" className="btn btn-secondary min-h-11" onClick={() => refresh('')} disabled={loading}>
              <RefreshIcon size={16} /><span>Làm mới</span>
            </button>
            {canCreate && (
              <button type="button" className="btn btn-primary min-h-11" onClick={() => { setNotice(''); setCreating(true) }}>
                <PlusIcon size={16} /><span>Gửi phản ánh</span>
              </button>
            )}
          </>
        )}
      />

      {notice && <p className="alert alert-success" role="status"><span>{notice}</span></p>}
      {error && <p className="alert alert-error" role="alert"><span>{error}</span></p>}

      <section aria-label="Thống kê phản ánh" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Chờ duyệt" value={loading ? '…' : counts.OPEN} tone={counts.OPEN ? 'warning' : 'default'} icon={MessageSquareIcon} />
        <StatCard label="Đang xử lý" value={loading ? '…' : counts.IN_PROGRESS} icon={RefreshIcon} />
        <StatCard label="Đã giải quyết" value={loading ? '…' : counts.RESOLVED} tone={counts.RESOLVED ? 'success' : 'default'} icon={CheckCircleIcon} />
        <StatCard label="Đã đóng / Từ chối" value={loading ? '…' : `${counts.CLOSED} / ${counts.REJECTED}`} />
      </section>
      {counts.RESOLVED > 0 && (
        <p className="alert alert-info" role="status">
          Có {counts.RESOLVED} phản ánh đã được giải quyết. Mở phản ánh và bấm “Xác nhận đã xong” nếu vấn đề đã ổn.
        </p>
      )}

      <div role="search" aria-label="Lọc phản ánh">
        <FilterBar>
          <FilterField id="ticket-filter-status" label="Trạng thái">
            <select id="ticket-filter-status" className="form-control min-h-11 w-full" value={filters.status} onChange={(event) => setFilter('status', event.target.value)}>
              <option value="">Tất cả trạng thái</option>
              {TICKET_STATUS_ORDER.map((status) => <option key={status} value={status}>{TICKET_STATUSES[status].label}</option>)}
            </select>
          </FilterField>
          <FilterField id="ticket-filter-category" label="Loại phản ánh">
            <select id="ticket-filter-category" className="form-control min-h-11 w-full" value={filters.category} onChange={(event) => setFilter('category', event.target.value)}>
              <option value="">Tất cả loại</option>
              {TICKET_CATEGORIES.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
            </select>
          </FilterField>
        </FilterBar>
      </div>

      <section className="table-card" aria-labelledby="ticket-table-title">
        <h2 id="ticket-table-title" className="section-title">Danh sách phản ánh</h2>
        {!loading && (tickets?.length ?? 0) === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 pt-4 pb-10 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-(--primary-light) text-(--primary)" aria-hidden="true"><MessageSquareIcon size={22} /></span>
            <p className="m-0 font-semibold text-slate-800">Hộ chưa gửi phản ánh nào.</p>
            <p className="m-0 max-w-md text-sm text-slate-500">Gặp sự cố trong tòa nhà hoặc thấy thông tin nhân khẩu bị sai? Gửi phản ánh để Ban quản trị xử lý.</p>
            {canCreate && <button type="button" className="btn btn-primary min-h-11" onClick={() => setCreating(true)}><PlusIcon size={16} /><span>Gửi phản ánh</span></button>}
          </div>
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-label="Bảng danh sách phản ánh">
            <table className="modern-table">
              <caption className="sr-only">Phản ánh của hộ, mới nhất trước</caption>
              <thead>
                <tr>
                  <th scope="col">Ngày gửi</th>
                  <th scope="col">Tiêu đề</th>
                  <th scope="col">Loại</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col" className="text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={5} className="py-8 text-center">Đang tải danh sách phản ánh…</td></tr>
                ) : shown.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-slate-500">Không có phản ánh phù hợp với bộ lọc.</td></tr>
                ) : shown.map((ticket) => (
                  <tr key={ticket.id}>
                    <td data-label="Ngày gửi" className="whitespace-nowrap">{formatDateTimeVietnam(ticket.createdAt)}</td>
                    <td data-label="Tiêu đề">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-slate-900 wrap-anywhere">
                        {ticket.title}
                        {ticket.attachments?.length > 0 && <PaperclipIcon size={14} className="shrink-0 text-slate-400" />}
                        {ticket.attachments?.length > 0 && <span className="sr-only">(có {ticket.attachments.length} file minh chứng)</span>}
                      </span>
                    </td>
                    <td data-label="Loại">{categoryLabel(ticket.category, { short: true })}</td>
                    <td data-label="Trạng thái"><TicketStatusBadge status={ticket.status} /></td>
                    <td data-label="Thao tác" className="text-right">
                      <button type="button" className="btn btn-outline btn-sm min-h-11" onClick={() => { setNotice(''); setOpenId(ticket.id) }}>
                        Xem chi tiết
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={currentPage} totalPages={totalPages} totalElements={filtered.length} unit="phản ánh" onPageChange={setPage} />
      </section>

      {creating && (
        <TicketFormModal
          households={households}
          onClose={() => setCreating(false)}
          onCreated={(ticket) => refresh(`Đã gửi phản ánh "${ticket.title}". Ban quản trị sẽ xem xét và phản hồi.`)}
        />
      )}
      {openId && (
        <TicketDetailModal
          ticketId={openId}
          placeLabel={placeOf(tickets?.find((ticket) => ticket.id === openId)?.householdId)}
          onClose={() => setOpenId(null)}
          onChanged={(message) => refresh(message)}
        />
      )}
    </div>
  )
}
