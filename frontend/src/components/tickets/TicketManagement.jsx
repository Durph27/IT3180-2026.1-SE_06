import { useEffect, useMemo, useState } from 'react'
import { getAllTicketsApi, getTicketCountsApi, ticketErrorMessage } from '../../api/tickets'
import { getAllApartmentsApi } from '../../api/apartments'
import { getActiveOccupanciesApi } from '../../api/households'
import { useAuth } from '../../hooks/useAuth'
import { useHouseholdApartmentCodes } from '../../hooks/useHouseholdApartmentCodes'
import { useTicketStaff } from '../../hooks/useTicketStaff'
import { downloadXlsx } from '../../utils/excelExport'
import { householdPlaceLabel } from '../../utils/billingUtils'
import { formatDateTimeVietnam } from '../../utils/maintenanceUtils'
import { todayInVietnam } from '../../residents/validation'
import {
  categoryLabel,
  filterTickets,
  MANAGEMENT_LIMIT,
  TICKET_CATEGORIES,
  TICKET_STATUS_ORDER,
  TICKET_STATUSES,
  ticketExportSheet,
} from '../../utils/ticketValidation'
import PageHeader from '../PageHeader'
import StatCard from '../StatCard'
import FilterBar, { FilterField } from '../FilterBar'
import Pagination from '../Pagination'
import { AlertCircleIcon, CheckCircleIcon, DownloadIcon, MessageSquareIcon, PaperclipIcon, RefreshIcon } from '../Icons'
import TicketHandleModal from './TicketHandleModal'
import TicketStatusBadge from './TicketStatusBadge'

const PAGE_SIZE = 10
const NO_FILTERS = { status: '', category: '', assignedTo: '' }

/**
 * /phan-anh for the board (ticket.handle): building-wide counts, the newest tickets with filters,
 * Excel export of what is shown, and a dialog to accept, reject, resolve, reopen, close or assign.
 */
export default function TicketManagement({ initialNotice = '' }) {
  const { user, hasPermission } = useAuth()
  const staff = useTicketStaff(hasPermission('user.read'))

  const [filters, setFilters] = useState(NO_FILTERS)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [version, setVersion] = useState(0)
  const [notice, setNotice] = useState(initialNotice)
  const [openId, setOpenId] = useState(null)
  const [result, setResult] = useState({ key: '', rows: [], error: '' })
  const [counts, setCounts] = useState(null)
  const [exporting, setExporting] = useState(false)

  const requestKey = JSON.stringify([filters, version])
  useEffect(() => {
    const controller = new AbortController()
    const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value))
    getAllTicketsApi(params, controller.signal, MANAGEMENT_LIMIT)
      .then((rows) => { if (!controller.signal.aborted) setResult({ key: requestKey, rows, error: '' }) })
      .catch((cause) => {
        if (!controller.signal.aborted) setResult({ key: requestKey, rows: [], error: ticketErrorMessage(cause, 'Không tải được danh sách phản ánh.') })
      })
    return () => controller.abort()
  }, [filters, requestKey])

  useEffect(() => {
    const controller = new AbortController()
    getTicketCountsApi(controller.signal)
      .then((values) => { if (!controller.signal.aborted) setCounts(values) })
      .catch(() => { if (!controller.signal.aborted) setCounts(null) })
    return () => controller.abort()
  }, [version])

  const loading = result.key !== requestKey
  // Kept while a reload runs, so an open ticket keeps its apartment label.
  const rows = result.rows
  const nameOf = (id) => (id === user?.id ? `${staff.names.get(id) ?? 'Tôi'} (bạn)` : staff.names.get(id) ?? '')

  const filtered = useMemo(() => (loading ? [] : filterTickets(rows, { query })), [loading, rows, query])
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages - 1)
  const shown = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
  const openHouseholdId = rows.find((ticket) => ticket.id === openId)?.householdId
  const places = useHouseholdApartmentCodes([...shown.map((ticket) => ticket.householdId), openHouseholdId])
  const placeOf = (householdId) => (places[householdId] ? `Căn ${places[householdId]}` : '')
  const truncated = !loading && result.rows.length >= MANAGEMENT_LIMIT
  const hasFilters = Object.values(filters).some(Boolean) || query.trim()

  const setFilter = (name, value) => { setFilters((current) => ({ ...current, [name]: value })); setPage(0) }
  const refresh = (message = '') => { setNotice(message); setVersion((value) => value + 1) }
  const count = (key) => (counts ? counts[key] : '…')
  const exportExcel = async () => {
    setExporting(true)
    setNotice('')
    try {
      const at = todayInVietnam()
      // Every exported row needs its apartment, so the building-wide lists are loaded once here.
      const [occupancies, apartments] = await Promise.all([getActiveOccupanciesApi(at), getAllApartmentsApi()]).catch(() => [[], []])
      const place = (householdId) => householdPlaceLabel(householdId, { occupancies, apartments, at })
      downloadXlsx(`phan-anh-${at}.xlsx`, [ticketExportSheet(filtered, { placeOf: place, nameOf: (id) => staff.names.get(id) ?? '' })])
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="user-management-container">
      <PageHeader
        title="Quản lý phản ánh"
        description="Tiếp nhận, phân công và cập nhật tiến độ xử lý phản ánh của cư dân."
        actions={(
          <>
            <button type="button" className="btn btn-secondary min-h-11" onClick={() => refresh()} disabled={loading}>
              <RefreshIcon size={16} /><span>Làm mới</span>
            </button>
            <button type="button" className="btn btn-primary min-h-11" onClick={exportExcel} disabled={loading || exporting || filtered.length === 0}>
              <DownloadIcon size={16} /><span>{exporting ? 'Đang xuất…' : `Xuất Excel${filtered.length ? ` (${filtered.length})` : ''}`}</span>
            </button>
          </>
        )}
      />

      {notice && <p className="alert alert-success" role="status"><span>{notice}</span></p>}
      {result.error && !loading && <p className="alert alert-error" role="alert"><span>{result.error}</span></p>}
      {staff.error && <p className="alert alert-info" role="status"><span>{staff.error}</span></p>}

      <section aria-label="Thống kê phản ánh toàn tòa nhà" className="grid grid-cols-2 gap-4 md:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Chờ duyệt" value={count('OPEN')} tone={counts?.OPEN ? 'warning' : 'default'} icon={MessageSquareIcon} />
        <StatCard label="Đang xử lý" value={count('IN_PROGRESS')} icon={RefreshIcon} />
        <StatCard label="Đã giải quyết" value={count('RESOLVED')} tone={counts?.RESOLVED ? 'success' : 'default'} icon={CheckCircleIcon} />
        <StatCard label="Từ chối" value={count('REJECTED')} />
        <StatCard label="Đã đóng" value={count('CLOSED')} />
        <StatCard label="Sai sót TT chờ duyệt" value={count('openCorrections')} tone={counts?.openCorrections ? 'danger' : 'default'} icon={AlertCircleIcon} />
      </section>

      <div role="search" aria-label="Lọc phản ánh">
        <FilterBar>
          <FilterField id="ticket-search" label="Tìm theo tiêu đề">
            <input id="ticket-search" type="search" className="form-control min-h-11 w-full" value={query} placeholder="Ví dụ: thang máy" onChange={(event) => { setQuery(event.target.value); setPage(0) }} />
          </FilterField>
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
          {staff.handlers.length > 0 && (
            <FilterField id="ticket-filter-assignee" label="Người xử lý">
              <select id="ticket-filter-assignee" className="form-control min-h-11 w-full" value={filters.assignedTo} onChange={(event) => setFilter('assignedTo', event.target.value)}>
                <option value="">Tất cả</option>
                {staff.handlers.map((item) => <option key={item.id} value={item.id}>{item.id === user?.id ? `${item.displayName} (bạn)` : item.displayName}</option>)}
              </select>
            </FilterField>
          )}
          {hasFilters && (
            <button type="button" className="btn btn-outline min-h-11" onClick={() => { setFilters(NO_FILTERS); setQuery(''); setPage(0) }}>Xóa lọc</button>
          )}
        </FilterBar>
      </div>
      {truncated && (
        <p className="alert alert-info" role="status">
          Đang hiển thị {MANAGEMENT_LIMIT.toLocaleString('vi-VN')} phản ánh mới nhất. Dùng bộ lọc để thu hẹp danh sách.
        </p>
      )}

      <section className="table-card" aria-labelledby="ticket-admin-table-title">
        <h2 id="ticket-admin-table-title" className="section-title">Danh sách phản ánh</h2>
        <div className="table-wrapper" tabIndex={0} role="region" aria-label="Bảng phản ánh của cư dân">
          <table className="modern-table">
            <caption className="sr-only">Phản ánh của cư dân, mới nhất trước</caption>
            <thead>
              <tr>
                <th scope="col" className="whitespace-nowrap">Ngày gửi</th>
                <th scope="col" className="whitespace-nowrap">Căn hộ</th>
                <th scope="col">Tiêu đề</th>
                <th scope="col" className="whitespace-nowrap">Loại</th>
                <th scope="col" className="whitespace-nowrap">Trạng thái</th>
                <th scope="col" className="whitespace-nowrap">Người xử lý</th>
                <th scope="col" className="text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="py-8 text-center">Đang tải danh sách phản ánh…</td></tr>
              ) : shown.length === 0 ? (
                <tr><td colSpan={7} className="py-8 text-center text-slate-500">{hasFilters ? 'Không có phản ánh phù hợp với bộ lọc.' : 'Chưa có phản ánh nào từ cư dân.'}</td></tr>
              ) : shown.map((ticket) => (
                <tr key={ticket.id}>
                  <td data-label="Ngày gửi" className="whitespace-nowrap">{formatDateTimeVietnam(ticket.createdAt)}</td>
                  <td data-label="Căn hộ" className="whitespace-nowrap">{places[ticket.householdId] || '—'}</td>
                  <td data-label="Tiêu đề">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-slate-900 wrap-anywhere">
                      {ticket.title}
                      {ticket.attachments?.length > 0 && <PaperclipIcon size={14} className="shrink-0 text-slate-400" />}
                      {ticket.attachments?.length > 0 && <span className="sr-only">(có {ticket.attachments.length} file minh chứng)</span>}
                    </span>
                  </td>
                  <td data-label="Loại">{categoryLabel(ticket.category, { short: true })}</td>
                  <td data-label="Trạng thái"><TicketStatusBadge status={ticket.status} /></td>
                  <td data-label="Người xử lý" className="whitespace-nowrap">{ticket.assignedTo ? nameOf(ticket.assignedTo) || 'Đã phân công' : <span className="text-slate-500">Chưa phân công</span>}</td>
                  <td data-label="Thao tác" className="text-right">
                    <button type="button" className="btn btn-outline btn-sm min-h-11" onClick={() => { setNotice(''); setOpenId(ticket.id) }} aria-label={`Xử lý phản ánh ${ticket.title}`}>
                      Xử lý
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination page={currentPage} totalPages={totalPages} totalElements={filtered.length} unit="phản ánh" onPageChange={setPage} />
      </section>

      {openId && (
        <TicketHandleModal
          ticketId={openId}
          placeLabel={placeOf(rows.find((ticket) => ticket.id === openId)?.householdId)}
          staff={staff}
          onClose={() => setOpenId(null)}
          onChanged={(message) => refresh(message)}
        />
      )}
    </div>
  )
}
