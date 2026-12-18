import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { apiErrorMessage } from '../api/errors'
import { getAllApartmentsApi } from '../api/apartments'
import { getBillingPeriodsApi } from '../api/billing'
import { getCampaignsApi } from '../api/contributions'
import { getAllHouseholdsApi, getActiveOccupanciesApi } from '../api/households'
import { getAllPaymentsApi } from '../api/payments'
import {
  exportReportCsvApi,
  getAllContributionReportRowsApi,
  getAllDebtReportRowsApi,
  getRevenueReportApi,
} from '../api/reports'
import { formatDate, formatMoney, periodMonthLabel, toCents } from '../utils/billingUtils'
import { downloadXlsx } from '../utils/excelExport'
import { formatDateTime, PAYMENT_CHANNEL_LABELS, saveBlobAs } from '../utils/paymentUtils'
import {
  buildChannelBreakdown,
  buildFinancialReportExcelSheets,
  buildMonthlyRevenueSeries,
  filterPostedPaymentsInRange,
  getReportDatePreset,
} from '../utils/reportUtils'
import ForbiddenView from '../components/ForbiddenView'
import PageHeader from '../components/PageHeader'
import StatCard from '../components/StatCard'
import StatusBadge from '../components/StatusBadge'
import {
  AlertTriangleIcon,
  BarChartIcon,
  CheckCircleIcon,
  DownloadIcon,
  QrCodeIcon,
  ReceiptIcon,
  RefreshIcon,
  WalletIcon,
} from '../components/Icons'

const PRESET_OPTIONS = [
  { id: 'this_month', label: 'Tháng này' },
  { id: 'last_month', label: 'Tháng trước' },
  { id: 'this_quarter', label: 'Quý này' },
  { id: 'last_6_months', label: '6 tháng' },
  { id: 'this_year', label: 'Năm nay' },
]

export default function ReportsPage({ onBack }) {
  const { hasPermission } = useAuth()
  const canRevenue = hasPermission('report.revenue')
  const canDebts = hasPermission('report.debts')
  const canContributions = hasPermission('report.contributions')
  const canExport = hasPermission('report.export')
  const canReadPayments = hasPermission('payment.read')
  const canReadPeriods = hasPermission('billing-period.read')
  const canReadCampaigns = hasPermission('campaign.read')
  const canReadApartments = hasPermission('apartment.read')
  const canReadHouseholds = hasPermission('household.read')
  const canReadOccupancies = hasPermission('occupancy.read')

  if (!canRevenue && !canDebts && !canContributions) {
    return <ForbiddenView onBack={onBack} />
  }

  return (
    <ReportsContent
      canRevenue={canRevenue}
      canDebts={canDebts}
      canContributions={canContributions}
      canExport={canExport}
      canReadPayments={canReadPayments}
      canReadPeriods={canReadPeriods}
      canReadCampaigns={canReadCampaigns}
      canReadApartments={canReadApartments}
      canReadHouseholds={canReadHouseholds}
      canReadOccupancies={canReadOccupancies}
    />
  )
}

function ReportsContent({
  canRevenue,
  canDebts,
  canContributions,
  canExport,
  canReadPayments,
  canReadPeriods,
  canReadCampaigns,
  canReadApartments,
  canReadHouseholds,
  canReadOccupancies,
}) {
  const [preset, setPreset] = useState('this_month')
  const [range, setRange] = useState(() => getReportDatePreset('this_month'))
  const [selectedPeriodId, setSelectedPeriodId] = useState('')
  const [activeTab, setActiveTab] = useState(() => (canRevenue ? 'revenue' : canDebts ? 'debts' : 'contributions'))
  const [refreshTick, setRefreshTick] = useState(0)
  const [exporting, setExporting] = useState('')
  const [actionError, setActionError] = useState('')
  const [loaded, setLoaded] = useState(null)

  const queryKey = `${range.from}|${range.to}|${selectedPeriodId}|${refreshTick}`
  const isLoaded = loaded?.key === queryKey
  const loading = !isLoaded

  const fetchSnapshot = useCallback(
    async (signal) => {
      const results = await Promise.allSettled([
        canRevenue ? getRevenueReportApi(range, signal) : Promise.resolve(null),
        canDebts ? getAllDebtReportRowsApi(selectedPeriodId ? { periodId: selectedPeriodId } : {}, signal) : Promise.resolve([]),
        canContributions ? getAllContributionReportRowsApi({}, signal) : Promise.resolve([]),
        canReadPayments ? getAllPaymentsApi({}, signal) : Promise.resolve([]),
        canReadPeriods ? getBillingPeriodsApi(signal) : Promise.resolve([]),
        canReadCampaigns ? getCampaignsApi(signal) : Promise.resolve([]),
        canReadApartments ? getAllApartmentsApi({ signal }) : Promise.resolve([]),
        canReadHouseholds ? getAllHouseholdsApi(signal) : Promise.resolve([]),
        canReadOccupancies ? getActiveOccupanciesApi(undefined, signal) : Promise.resolve([]),
      ])

      const pick = (idx, fallback) => (results[idx]?.status === 'fulfilled' ? results[idx].value : fallback)
      const firstErr = results.find((r) => r.status === 'rejected' && r.reason?.name !== 'CanceledError')?.reason

      return {
        revenue: pick(0, null),
        debtRows: pick(1, []),
        contributionRows: pick(2, []),
        allPayments: pick(3, []),
        periods: pick(4, []),
        campaigns: pick(5, []),
        apartments: pick(6, []),
        households: pick(7, []),
        occupancies: pick(8, []),
        error: firstErr ? apiErrorMessage(firstErr, 'Một phần dữ liệu báo cáo chưa tải được.') : '',
        updatedAt: new Date().toISOString(),
      }
    },
    [
      range,
      selectedPeriodId,
      canRevenue,
      canDebts,
      canContributions,
      canReadPayments,
      canReadPeriods,
      canReadCampaigns,
      canReadApartments,
      canReadHouseholds,
      canReadOccupancies,
    ]
  )

  useEffect(() => {
    const controller = new AbortController()
    fetchSnapshot(controller.signal).then((snapshot) => {
      if (!controller.signal.aborted) {
        setLoaded({ key: queryKey, ...snapshot })
      }
    })
    return () => controller.abort()
  }, [fetchSnapshot, queryKey])

  // Gentle 15-second background sync when tab is visible
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      fetchSnapshot().then((snapshot) => {
        setLoaded((prev) => (prev?.key === queryKey ? { key: queryKey, ...snapshot } : prev))
      })
    }, 15000)
    return () => clearInterval(timer)
  }, [fetchSnapshot, queryKey])

  const lookups = useMemo(() => {
    const householdMap = {}
    for (const hh of loaded?.households ?? []) householdMap[hh.id] = hh
    const aptById = {}
    for (const apt of loaded?.apartments ?? []) aptById[apt.id] = apt
    const apartmentMap = {}
    for (const occ of loaded?.occupancies ?? []) {
      if (aptById[occ.apartmentId]) apartmentMap[occ.householdId] = aptById[occ.apartmentId]
    }
    const periodMap = {}
    for (const p of loaded?.periods ?? []) periodMap[p.id] = p
    const campaignMap = {}
    for (const c of loaded?.campaigns ?? []) campaignMap[c.id] = c
    return { householdMap, apartmentMap, periodMap, campaignMap }
  }, [loaded])

  const paymentsInRange = useMemo(
    () => filterPostedPaymentsInRange(loaded?.allPayments ?? [], range.from, range.to),
    [loaded?.allPayments, range.from, range.to]
  )

  const channelBreakdown = useMemo(
    () => buildChannelBreakdown(loaded?.revenue, paymentsInRange),
    [loaded?.revenue, paymentsInRange]
  )

  const monthlySeries = useMemo(
    () => buildMonthlyRevenueSeries(loaded?.allPayments ?? [], range.from, range.to),
    [loaded?.allPayments, range.from, range.to]
  )

  const maxMonthlyCents = useMemo(() => {
    let max = 0n
    for (const item of monthlySeries) {
      if (item.amountCents > max) max = item.amountCents
    }
    return max
  }, [monthlySeries])

  const qrStats = channelBreakdown.find((c) => c.channel === 'QR') ?? { amountCents: 0n, percent: 0 }
  const totalRevenueCents = toCents(loaded?.revenue?.totalCollected)

  const totalDebtCents = useMemo(
    () => (loaded?.debtRows ?? []).reduce((sum, row) => sum + toCents(row.outstandingAmount), 0n),
    [loaded?.debtRows]
  )
  const debtHouseholdsCount = useMemo(
    () => new Set((loaded?.debtRows ?? []).map((row) => row.householdId)).size,
    [loaded?.debtRows]
  )
  const totalContributionCents = useMemo(
    () => (loaded?.contributionRows ?? []).reduce((sum, row) => sum + toCents(row.paidAmount), 0n),
    [loaded?.contributionRows]
  )

  const handleSelectPreset = (nextPreset) => {
    setPreset(nextPreset)
    setRange(getReportDatePreset(nextPreset))
  }

  const handleExportCsv = async (type) => {
    if (!canExport) return
    setExporting(type)
    setActionError('')
    try {
      const params =
        type === 'revenue'
          ? { from: range.from, to: range.to }
          : type === 'debts' && selectedPeriodId
            ? { periodId: selectedPeriodId }
            : {}
      const { blob, filename } = await exportReportCsvApi(type, params)
      saveBlobAs(blob, filename)
    } catch (err) {
      setActionError(apiErrorMessage(err, 'Không thể xuất file CSV báo cáo.'))
    } finally {
      setExporting('')
    }
  }

  const handleExportExcel = () => {
    if (!canExport || !loaded) return
    const sheets = buildFinancialReportExcelSheets({
      from: range.from,
      to: range.to,
      revenue: loaded.revenue,
      paymentsInRange,
      debtRows: loaded.debtRows,
      contributionRows: loaded.contributionRows,
      ...lookups,
    })
    downloadXlsx(`bao-cao-tai-chinh-${range.from}-${range.to}.xlsx`, sheets)
  }

  const displayError = actionError || loaded?.error

  return (
    <div className="user-management-container space-y-6">
      <PageHeader
        title="Báo cáo tài chính"
        description="Thống kê tổng thu theo kênh thanh toán, công nợ tồn đọng và xuất báo cáo định kỳ."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setRefreshTick((v) => v + 1)}
              disabled={loading}
            >
              <RefreshIcon size={16} />
              <span>Làm mới</span>
            </button>
            {canExport && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading || !loaded}
                onClick={handleExportExcel}
              >
                <DownloadIcon size={16} />
                <span>Xuất Excel (.xlsx)</span>
              </button>
            )}
          </div>
        }
      />

      {displayError && (
        <div className="alert alert-error flex items-center gap-2" role="alert">
          <AlertTriangleIcon size={16} className="shrink-0" />
          <span className="text-sm">{displayError}</span>
        </div>
      )}

      {/* Filter Bar */}
      <section className="rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-xs" aria-label="Bộ lọc báo cáo">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`btn btn-sm ${preset === opt.id ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => handleSelectPreset(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="report-from" className="mb-1 block text-xs font-semibold text-slate-600">Từ ngày</label>
              <input
                id="report-from"
                type="date"
                className="form-control min-h-10 text-sm"
                value={range.from}
                onChange={(e) => {
                  setPreset('custom')
                  setRange((prev) => ({ ...prev, from: e.target.value }))
                }}
              />
            </div>
            <div>
              <label htmlFor="report-to" className="mb-1 block text-xs font-semibold text-slate-600">Đến ngày</label>
              <input
                id="report-to"
                type="date"
                className="form-control min-h-10 text-sm"
                value={range.to}
                onChange={(e) => {
                  setPreset('custom')
                  setRange((prev) => ({ ...prev, to: e.target.value }))
                }}
              />
            </div>
            {canReadPeriods && (
              <div>
                <label htmlFor="report-period" className="mb-1 block text-xs font-semibold text-slate-600">Kỳ công nợ</label>
                <select
                  id="report-period"
                  className="form-control min-h-10 text-sm"
                  value={selectedPeriodId}
                  onChange={(e) => setSelectedPeriodId(e.target.value)}
                >
                  <option value="">Tất cả các kỳ</option>
                  {(loaded?.periods ?? []).map((p) => (
                    <option key={p.id} value={p.id}>{periodMonthLabel(p)} ({p.code})</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
        {loaded?.updatedAt && (
          <p className="m-0 mt-2.5 text-right text-[11px] text-slate-400">
            Đồng bộ tự động · Cập nhật lần cuối {formatDateTime(loaded.updatedAt)}
          </p>
        )}
      </section>

      {/* KPI Strip */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Chỉ số tài chính tổng hợp">
        <StatCard
          label="Tổng thực thu"
          value={loading ? '…' : formatMoney(totalRevenueCents)}
          tone="success"
          icon={CheckCircleIcon}
        />
        <StatCard
          label={`Thu qua VietQR (${qrStats.percent.toFixed(1)}%)`}
          value={loading ? '…' : formatMoney(qrStats.amountCents)}
          tone="info"
          icon={QrCodeIcon}
        />
        <StatCard
          label={`Tổng nợ đọng (${debtHouseholdsCount} hộ)`}
          value={loading ? '…' : formatMoney(totalDebtCents)}
          tone={totalDebtCents > 0n ? 'warning' : 'default'}
          icon={ReceiptIcon}
        />
        <StatCard
          label="Đóng góp tự nguyện"
          value={loading ? '…' : formatMoney(totalContributionCents)}
          icon={WalletIcon}
        />
      </section>

      {/* Visual Charts */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-solid border-slate-200 bg-white p-5 shadow-xs" aria-labelledby="chart-channels-title">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 id="chart-channels-title" className="m-0 text-base font-bold text-slate-900">
                Cơ cấu thực thu theo kênh thanh toán
              </h2>
              <p className="m-0 mt-0.5 text-xs text-slate-500">
                Từ {formatDate(range.from)} đến {formatDate(range.to)}
              </p>
            </div>
            <BarChartIcon size={20} className="text-slate-400" />
          </div>
          <div className="space-y-3.5">
            {channelBreakdown.map((item) => (
              <div key={item.channel}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    {item.label} <span className="text-slate-400">({item.count} GD)</span>
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {formatMoney(item.amountCents)} ({item.percent.toFixed(1)}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${
                      item.channel === 'QR'
                        ? 'bg-indigo-600'
                        : item.channel === 'BANK_TRANSFER'
                          ? 'bg-sky-600'
                          : item.channel === 'CASH'
                            ? 'bg-emerald-600'
                            : 'bg-purple-600'
                    }`}
                    style={{ width: `${Math.min(100, item.percent)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-solid border-slate-200 bg-white p-5 shadow-xs" aria-labelledby="chart-monthly-title">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 id="chart-monthly-title" className="m-0 text-base font-bold text-slate-900">
                Xu hướng thực thu theo tháng
              </h2>
              <p className="m-0 mt-0.5 text-xs text-slate-500">Tổng hợp giao dịch đã ghi sổ</p>
            </div>
          </div>
          {monthlySeries.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">Chưa có dữ liệu thu theo tháng trong khoảng chọn.</p>
          ) : (
            <div className="flex h-44 items-end gap-2 pt-4">
              {monthlySeries.map((entry) => {
                const pct = maxMonthlyCents > 0n
                  ? Math.max(6, Number((entry.amountCents * 100n) / maxMonthlyCents))
                  : 0
                return (
                  <div key={entry.key} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                    <span className="max-w-full truncate text-[10px] font-semibold text-slate-600 tabular-nums" title={formatMoney(entry.amountCents)}>
                      {entry.amountCents > 0n ? `${(entry.amountCents / 100000n).toLocaleString('vi-VN')}k` : '0'}
                    </span>
                    <div className="flex h-28 w-full items-end justify-center">
                      <div
                        className="w-full max-w-10 rounded-t-md bg-(--primary)"
                        style={{ height: `${entry.amountCents > 0n ? pct : 3}%`, opacity: entry.amountCents > 0n ? 1 : 0.2 }}
                        title={`${entry.label}: ${formatMoney(entry.amountCents)}`}
                      />
                    </div>
                    <span className="text-[11px] font-medium text-slate-500">{entry.label}</span>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Tabbed Detail Tables */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Chi tiết báo cáo">
          {canRevenue && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'revenue'}
              className={`btn btn-sm ${activeTab === 'revenue' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setActiveTab('revenue')}
            >
              Giao dịch thực thu ({paymentsInRange.length})
            </button>
          )}
          {canDebts && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'debts'}
              className={`btn btn-sm ${activeTab === 'debts' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setActiveTab('debts')}
            >
              Công nợ tồn đọng ({loaded?.debtRows?.length ?? 0})
            </button>
          )}
          {canContributions && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'contributions'}
              className={`btn btn-sm ${activeTab === 'contributions' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setActiveTab('contributions')}
            >
              Đóng góp tự nguyện ({loaded?.contributionRows?.length ?? 0})
            </button>
          )}
        </div>

        {canExport && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={Boolean(exporting)}
            onClick={() => handleExportCsv(activeTab)}
          >
            <DownloadIcon size={15} />
            <span>{exporting === activeTab ? 'Đang xuất CSV…' : 'Xuất CSV bảng này'}</span>
          </button>
        )}
      </div>

      {activeTab === 'revenue' && canRevenue && (
        <section className="table-card" aria-label="Chi tiết giao dịch thực thu">
          <div className="table-wrapper">
            <table className="modern-table">
              <thead>
                <tr>
                  <th scope="col">Số phiếu</th>
                  <th scope="col">Căn hộ / Hộ</th>
                  <th scope="col">Kênh thanh toán</th>
                  <th scope="col">Thời gian thu</th>
                  <th scope="col" className="text-right!">Số tiền</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={5} className="empty-table-cell">Đang tải dữ liệu…</td></tr>
                ) : paymentsInRange.length === 0 ? (
                  <tr><td colSpan={5} className="empty-table-cell">Không có giao dịch thu tiền trong khoảng thời gian đã chọn.</td></tr>
                ) : (
                  paymentsInRange.slice(0, 50).map((p) => {
                    const hh = lookups.householdMap[p.householdId]
                    const apt = lookups.apartmentMap[p.householdId]
                    return (
                      <tr key={p.id}>
                        <td className="font-mono text-xs font-bold">
                          <span className="block max-w-[200px] truncate" title={p.paymentNo}>
                            {p.paymentNo}
                          </span>
                        </td>
                        <td>{apt ? `Phòng ${apt.code}` : '—'} · {hh?.code || p.householdId.slice(0, 8)}</td>
                        <td>
                          <StatusBadge tone={p.channel === 'QR' ? 'info' : p.channel === 'CASH' ? 'success' : 'neutral'}>
                            {PAYMENT_CHANNEL_LABELS[p.channel] || p.channel}
                          </StatusBadge>
                        </td>
                        <td className="text-xs text-slate-600">{formatDateTime(p.paidAt)}</td>
                        <td className="text-right! font-bold text-emerald-700 tabular-nums">{formatMoney(toCents(p.amount))}</td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'debts' && canDebts && (
        <section className="table-card" aria-label="Danh sách công nợ tồn đọng">
          <div className="table-wrapper">
            <table className="modern-table">
              <thead>
                <tr>
                  <th scope="col">Căn hộ / Hộ</th>
                  <th scope="col">Kỳ thu</th>
                  <th scope="col">Hạn nộp</th>
                  <th scope="col" className="text-right!">Phải thu</th>
                  <th scope="col" className="text-right!">Đã thu</th>
                  <th scope="col" className="text-right!">Còn nợ</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={6} className="empty-table-cell">Đang tải dữ liệu…</td></tr>
                ) : (loaded?.debtRows?.length ?? 0) === 0 ? (
                  <tr><td colSpan={6} className="empty-table-cell">Không còn hộ nào nợ đọng.</td></tr>
                ) : (
                  loaded.debtRows.map((row) => {
                    const hh = lookups.householdMap[row.householdId]
                    const apt = lookups.apartmentMap[row.householdId]
                    const period = lookups.periodMap[row.periodId]
                    return (
                      <tr key={`${row.householdId}-${row.periodId}`}>
                        <td>
                          <strong>{apt ? `Phòng ${apt.code}` : '—'}</strong>
                          <span className="block text-xs text-slate-500">{hh?.code || row.householdId.slice(0, 8)}</span>
                        </td>
                        <td>{period ? periodMonthLabel(period) : row.periodId}</td>
                        <td>{period ? formatDate(period.dueDate) : '—'}</td>
                        <td className="text-right! tabular-nums">{formatMoney(toCents(row.billedAmount))}</td>
                        <td className="text-right! tabular-nums text-emerald-700">{formatMoney(toCents(row.paidAmount))}</td>
                        <td className="text-right! font-bold tabular-nums text-amber-800">{formatMoney(toCents(row.outstandingAmount))}</td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'contributions' && canContributions && (
        <section className="table-card" aria-label="Thống kê đóng góp tự nguyện">
          <div className="table-wrapper">
            <table className="modern-table">
              <thead>
                <tr>
                  <th scope="col">Chiến dịch</th>
                  <th scope="col">Căn hộ / Hộ</th>
                  <th scope="col" className="text-right!">Cam kết</th>
                  <th scope="col" className="text-right!">Đã đóng góp</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={4} className="empty-table-cell">Đang tải dữ liệu…</td></tr>
                ) : (loaded?.contributionRows?.length ?? 0) === 0 ? (
                  <tr><td colSpan={4} className="empty-table-cell">Chưa phát sinh khoản đóng góp tự nguyện nào.</td></tr>
                ) : (
                  loaded.contributionRows.map((row) => {
                    const hh = lookups.householdMap[row.householdId]
                    const apt = lookups.apartmentMap[row.householdId]
                    const campaign = lookups.campaignMap[row.campaignId]
                    return (
                      <tr key={`${row.campaignId}-${row.householdId}`}>
                        <td className="font-semibold text-slate-900">{campaign?.name || row.campaignId}</td>
                        <td>{apt ? `Phòng ${apt.code}` : '—'} · {hh?.code || row.householdId.slice(0, 8)}</td>
                        <td className="text-right! tabular-nums">
                          {row.pledgedAmount == null ? '—' : formatMoney(toCents(row.pledgedAmount))}
                        </td>
                        <td className="text-right! font-bold tabular-nums text-emerald-700">
                          {formatMoney(toCents(row.paidAmount))}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
