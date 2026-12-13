import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { getAllUtilityBillsApi } from '../../api/utilities'
import { getInvoicesApi } from '../../api/billing'
import { apiErrorMessage } from '../../api/errors'
import { ROUTES } from '../../routes'
import { formatMoney, periodMonthLabel, toCents } from '../../utils/billingUtils'
import { formatDateVn } from '../../utils/residentDirectoryUtils'
import { todayInVietnam } from '../../residents/validation'
import StatCard from '../StatCard'
import StatusBadge from '../StatusBadge'
import Pagination from '../Pagination'
import ImportBillsPanel from './ImportBillsPanel'
import { AlertTriangleIcon, CheckCircleIcon, FileTextIcon } from '../Icons'

const PAGE_SIZE = 20

/** The provider's bills imported into one billing period, and the upload of new ones (UC-44). */
export default function UtilityBillsTab({ provider, period, context, canWrite }) {
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState({ revision: -1, bills: [], billedIds: new Set(), error: '' })
  const [page, setPage] = useState(0)
  const [notice, setNotice] = useState('')
  const loading = Boolean(period) && data.revision !== revision

  useEffect(() => {
    if (!period) return undefined
    const controller = new AbortController()
    const { signal } = controller
    Promise.all([
      getAllUtilityBillsApi({ periodId: period.id, providerId: provider.id }, signal),
      getInvoicesApi({ periodId: period.id }, signal),
    ])
      .then(([bills, invoices]) => {
        if (signal.aborted) return
        const billedIds = new Set(invoices.filter((invoice) => invoice.status !== 'CANCELLED')
          .flatMap((invoice) => invoice.lines ?? []).map((line) => line.utilityBillId).filter(Boolean))
        setData({ revision, bills, billedIds, error: '' })
      })
      .catch((err) => {
        if (!signal.aborted) setData({ revision, bills: [], billedIds: new Set(), error: apiErrorMessage(err, 'Không tải được hóa đơn đã nhập.') })
      })
    return () => controller.abort()
  }, [period, provider.id, revision])

  const rows = useMemo(() => data.bills.map((bill) => {
    const subscription = context.subscriptionById.get(bill.subscriptionId)
    return { ...bill, customerCode: subscription?.customerCode ?? '—', place: context.placeOf(subscription), billed: data.billedIds.has(bill.id) }
  }).sort((a, b) => a.place.localeCompare(b.place, 'vi') || a.providerBillNo.localeCompare(b.providerBillNo, 'vi')), [data, context])

  if (!period) {
    return (
      <div className="table-card">
        <div className="empty-state-box">
          <p className="font-semibold text-slate-900">Chưa có đợt thu nào</p>
          <p>Hóa đơn thu hộ được nhập vào một đợt thu. Hãy tạo đợt thu tháng ở trang <Link to={ROUTES.billing}>Đợt thu</Link> trước.</p>
        </div>
      </div>
    )
  }

  const total = rows.reduce((sum, row) => sum + toCents(row.amount), 0n)
  const billed = rows.filter((row) => row.billed).length
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages - 1)
  const pageRows = rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
  const month = periodMonthLabel(period).toLowerCase()

  return (
    <>
      {notice && (
        <div className="alert alert-success" role="status">
          <CheckCircleIcon size={18} className="shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {canWrite && (period.status === 'DRAFT' ? (
        <ImportBillsPanel
          provider={provider}
          providers={context.providers}
          period={period}
          subscriptions={context.subscriptions}
          existingBills={data.bills}
          placeOf={context.placeOf}
          disabled={loading || Boolean(data.error)}
          onImported={(result) => {
            setNotice(result.createdCount > 0
              ? `Đã nhập ${result.createdCount} hóa đơn${result.duplicateCount ? `, bỏ qua ${result.duplicateCount} hóa đơn đã có` : ''}. Hóa đơn được cộng vào phiếu báo phí của từng căn khi lập phiếu ${month} ở trang Đợt thu.`
              : `Không có hóa đơn mới; ${result.duplicateCount} hóa đơn đã được nhập trước đó.`)
            setRevision((value) => value + 1)
          }}
        />
      ) : (
        <p className="alert alert-info m-0" role="note">
          <span>Đợt thu {month} đã gửi cho cư dân nên không nhập thêm hóa đơn. Hóa đơn của nhà cung cấp gửi muộn hãy nhập vào đợt thu tháng sau.</span>
        </p>
      ))}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Hóa đơn đã nhập" value={loading ? '…' : rows.length} icon={FileTextIcon} />
        <StatCard label="Tổng tiền" value={loading ? '…' : formatMoney(total)} />
        <StatCard label="Đã lên phiếu báo phí" value={loading ? '…' : `${billed}/${rows.length}`} tone={!loading && billed < rows.length ? 'warning' : 'default'} />
      </div>

      <div className="table-card">
        <h2 id="utility-bills-title" className="section-title">Hóa đơn {provider.name} · {month}</h2>
        <div tabIndex={0} role="region" aria-labelledby="utility-bills-title" className="table-wrapper">
          <table className="modern-table">
            <thead>
              <tr>
                <th scope="col">Căn hộ · Hộ</th>
                <th scope="col">Mã khách hàng</th>
                <th scope="col">Số hóa đơn</th>
                <th scope="col" className="text-right!">Số tiền</th>
                <th scope="col">Ngày nhập</th>
                <th scope="col">Phiếu báo phí</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="empty-table-cell"><div className="table-loading-box"><div className="loading-spinner-ring" /><p>Đang tải hóa đơn…</p></div></td></tr>
              ) : data.error ? (
                <tr>
                  <td colSpan={6} className="empty-table-cell">
                    <div className="empty-state-box" role="alert">
                      <AlertTriangleIcon size={32} className="text-red-600" />
                      <p>{data.error}</p>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRevision((value) => value + 1)}>Thử lại</button>
                    </div>
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty-table-cell">
                    <div className="empty-state-box">
                      <FileTextIcon size={32} className="text-slate-400" />
                      <p className="font-semibold text-slate-900">Chưa nhập hóa đơn nào</p>
                      <p>{canWrite && period.status === 'DRAFT' ? 'Chọn file hóa đơn của nhà cung cấp ở trên để nhập.' : `${provider.name} chưa có hóa đơn trong đợt thu này.`}</p>
                    </div>
                  </td>
                </tr>
              ) : pageRows.map((row) => (
                <tr key={row.id}>
                  <th scope="row" className="row-header-th normal-case! tracking-normal! text-sm! font-semibold! text-slate-900!">{row.place}</th>
                  <td data-label="Mã khách hàng" className="font-mono text-[13px]">{row.customerCode}</td>
                  <td data-label="Số hóa đơn" className="font-mono text-[13px]">{row.providerBillNo}</td>
                  <td data-label="Số tiền" className="text-right! whitespace-nowrap">{formatMoney(toCents(row.amount))}</td>
                  <td data-label="Ngày nhập" className="whitespace-nowrap">{formatDateVn(todayInVietnam(new Date(row.importedAt)))}</td>
                  <td data-label="Phiếu báo phí">
                    <StatusBadge tone={row.billed ? 'success' : 'warning'}>{row.billed ? 'Đã lên phiếu' : 'Chờ lập phiếu'}</StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination page={currentPage} totalPages={totalPages} totalElements={rows.length} unit="hóa đơn" disabled={loading} onPageChange={setPage} />
      </div>
    </>
  )
}
