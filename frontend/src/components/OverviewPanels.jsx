import { useId } from 'react'
import { Link } from 'react-router'
import { MAINTENANCE_PAGE, ROUTES } from '../routes'
import { formatDate, formatMoney, periodMonthLabel, toCents } from '../utils/billingUtils'
import { formatDateTime, PAYMENT_CHANNEL_LABELS } from '../utils/paymentUtils'
import { formatDateVn } from '../utils/residentDirectoryUtils'
import { RESIDENCE_CHANGE_STATUS, RESIDENCE_CHANGE_TYPES } from '../utils/residenceValidation'
import { RatioRing } from './OverviewStats'
import StatusBadge from './StatusBadge'
import {
  AlertTriangleIcon,
  ApartmentIcon,
  BarChartIcon,
  CalendarIcon,
  CheckCircleIcon,
  CreditCardIcon,
  HomeIcon,
  QrCodeIcon,
  ReceiptIcon,
  ArrowRightIcon,
  ClockIcon,
  ShieldCheckIcon,
  UsersIcon,
  WalletIcon,
} from './Icons'

const PERIOD_BADGES = {
  DRAFT: { label: 'Bản nháp', tone: 'neutral' },
  ISSUED: { label: 'Đã phát hành', tone: 'success' },
  CLOSED: { label: 'Đã đóng', tone: 'neutral' },
}

export function BillingProgressCard({
  billingSummary,
  loading = false,
  canGenerate = false,
  canRecordPayment = false,
}) {
  const { currentPeriod, activeInvoiceCount, reconciliation, collectionPercent } = billingSummary || {}
  const periodBadge = currentPeriod ? PERIOD_BADGES[currentPeriod.status] || PERIOD_BADGES.DRAFT : null

  return (
    <section className="rounded-2xl border border-solid border-slate-200 bg-white p-5 shadow-xs" aria-labelledby="overview-billing-title">
      <div className="flex flex-wrap items-start justify-between gap-3 border-0 border-b border-solid border-slate-100 pb-3.5">
        <div>
          <h2 id="overview-billing-title" className="text-base font-bold text-slate-900">
            Tiến độ kỳ thu hiện tại
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {currentPeriod
              ? `${periodMonthLabel(currentPeriod)} · Hạn nộp ${formatDate(currentPeriod.dueDate)}`
              : loading
                ? 'Đang tải thông tin kỳ thu…'
                : 'Chưa có kỳ thu phí nào được khởi tạo.'}
          </p>
        </div>
        {periodBadge && <StatusBadge tone={periodBadge.tone}>{periodBadge.label}</StatusBadge>}
      </div>

      {!currentPeriod && !loading && (
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center">
          <p className="text-sm font-semibold text-slate-700">Chưa có kỳ thu để tổng hợp số liệu</p>
          {canGenerate && <p className="mt-1 text-xs text-slate-500">Tạo đợt thu đầu tiên trong mục Thu phí.</p>}
          <Link to={ROUTES.billing} className="btn btn-primary btn-sm mt-3 no-underline">
            Mở mục Thu phí
          </Link>
        </div>
      )}

      {currentPeriod && (
        <div className="mt-4 space-y-4">
          {currentPeriod.status === 'DRAFT' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-solid border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" />
              <span>
                {activeInvoiceCount === 0
                  ? 'Tháng này đang soạn và chưa có phiếu báo phí.'
                  : `Tháng này đang soạn: ${activeInvoiceCount} phiếu báo phí chờ gửi cho cư dân.`}
              </span>
            </div>
          )}

          {!reconciliation.isMatched && activeInvoiceCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-solid border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
              <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" />
              <span>
                Phát hiện {reconciliation.discrepantCount} phiếu báo phí lệch đối chiếu dòng phí. Kiểm tra ở phần Đối chiếu kế toán trong trang Đợt thu.
              </span>
            </div>
          )}

          <div className="overview-chart">
            <RatioRing percent={collectionPercent} label="Đã thu" />
            <dl>
              <div><dt>Tổng phải thu</dt><dd>{formatMoney(reconciliation.totalInvoiceAmount)}</dd></div>
              <div><dt>Đã thực thu</dt><dd>{formatMoney(reconciliation.totalPaid)}</dd></div>
              <div><dt>Còn nợ</dt><dd>{formatMoney(reconciliation.totalOutstanding)}</dd></div>
            </dl>
          </div>
          <p className="text-sm text-slate-600">
            {activeInvoiceCount
              ? `Đã thanh toán đủ ${reconciliation.paidCount}/${activeInvoiceCount} phiếu báo phí.`
              : 'Chưa có phiếu báo phí trong kỳ.'}
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Link to={ROUTES.billing} className="btn btn-secondary btn-sm no-underline">
              {canGenerate && currentPeriod.status === 'DRAFT' ? 'Gửi phiếu báo phí' : 'Xem phiếu báo phí'}
            </Link>
            {canRecordPayment && (
              <Link to={ROUTES.payments} className="btn btn-primary btn-sm no-underline">
                Ghi nhận thu tiền
              </Link>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

export function PendingResidenceChangesCard({
  changes = [],
  totalCount = 0,
  mode = 'pending', // 'pending' | 'approved' | 'household'
  loading = false,
}) {
  const isPending = mode === 'pending'
  const isHousehold = mode === 'household'
  const heading = isPending
    ? 'Hồ sơ cư trú chờ xử lý'
    : isHousehold
      ? 'Hồ sơ biến động cư trú gần đây'
      : 'Biến động cư trú đã duyệt gần đây'

  return (
    <section className="rounded-2xl border border-solid border-slate-200 bg-white p-5 shadow-xs" aria-labelledby="overview-changes-title">
      <div className="flex flex-wrap items-start justify-between gap-3 border-0 border-b border-solid border-slate-100 pb-3.5">
        <div>
          <h2 id="overview-changes-title" className="text-base font-bold text-slate-900">
            {heading}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {loading ? 'Đang tải hồ sơ…' : isPending
              ? totalCount > 0
                ? `Có ${totalCount} yêu cầu tạm trú, tạm vắng hoặc chuyển hộ cần xem xét.`
                : 'Không có hồ sơ biến động cư trú tồn đọng.'
              : isHousehold
                ? 'Theo dõi trạng thái các yêu cầu tạm trú, tạm vắng hoặc chuyển hộ đã gửi.'
                : 'Tổng hợp các thay đổi nhân khẩu, tạm trú, tạm vắng mới nhất.'}
          </p>
        </div>
        <Link to={ROUTES.residenceChanges} className="text-xs font-semibold text-(--primary) no-underline hover:underline">
          Xem tất cả →
        </Link>
      </div>

      {loading ? (
        <p className="mt-4 text-xs text-slate-500" role="status">Đang tải biến động cư trú…</p>
      ) : changes.length === 0 ? (
        <div className="mt-4 flex items-center gap-2.5 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600">
          <CheckCircleIcon size={16} className="shrink-0 text-emerald-600" />
          <span>{isPending ? 'Tất cả hồ sơ biến động cư trú đã được xử lý xong.' : 'Chưa phát sinh hồ sơ biến động cư trú nào.'}</span>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 p-0 list-none m-0">
          {changes.map((item) => {
            const typeMeta = RESIDENCE_CHANGE_TYPES[item.changeType] || { label: item.changeType }
            const statusMeta = RESIDENCE_CHANGE_STATUS[item.status] || { label: item.status, tone: 'neutral' }
            return (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900">{typeMeta.label}</span>
                  <span className="mt-0.5 block text-slate-500">
                    Hiệu lực: {formatDateVn(item.effectiveFrom)}
                    {item.effectiveTo ? ` → ${formatDateVn(item.effectiveTo)}` : ''}
                  </span>
                </div>
                <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export function RecentPaymentsCard({ paymentSummary, maintenanceSummary, loading = false, showMaintenance = false }) {
  const { postedTotal, cashTotal, bankTransferTotal, recentPayments } = paymentSummary || {}

  return (
    <section className="rounded-2xl border border-solid border-slate-200 bg-white p-5 shadow-xs" aria-labelledby="overview-payments-title">
      <div className="flex flex-wrap items-start justify-between gap-3 border-0 border-b border-solid border-slate-100 pb-3.5">
        <div>
          <h2 id="overview-payments-title" className="text-base font-bold text-slate-900">
            Phiếu thu gần đây
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {!loading && (
              <>
                Tiền mặt: <strong className="text-slate-700 tabular-nums">{formatMoney(cashTotal)}</strong> · Chuyển khoản:{' '}
                <strong className="text-slate-700 tabular-nums">{formatMoney(bankTransferTotal)}</strong>
              </>
            )}
          </p>
        </div>
        <Link to={ROUTES.payments} className="text-xs font-semibold text-(--primary) no-underline hover:underline">
          Mở Sổ thu tiền →
        </Link>
      </div>

      {!loading && showMaintenance && maintenanceSummary && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
          <span className="text-slate-600">
            Quỹ bảo trì ({maintenanceSummary.fundCount} quỹ) · Đã ghi sổ thu:{' '}
            <strong className="text-slate-800 tabular-nums">{formatMoney(postedTotal || 0n)}</strong>
          </span>
          <Link to={MAINTENANCE_PAGE} className="font-semibold text-(--primary) no-underline hover:underline">
            Số dư: {formatMoney(maintenanceSummary.totalBalance || 0n)} →
          </Link>
        </div>
      )}

      {loading ? (
        <p className="mt-4 text-xs text-slate-500" role="status">Đang tải nhật ký thu tiền…</p>
      ) : !recentPayments?.length ? (
        <p className="mt-4 text-xs text-slate-500">Chưa có phiếu thu nào được ghi nhận.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 p-0 list-none m-0">
          {recentPayments.map((pay) => (
            <li key={pay.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs">
              <div className="min-w-0 flex-1 basis-36">
                <span className="block truncate font-mono font-bold text-slate-900" title={pay.paymentNo}>
                  {pay.paymentNo}
                </span>
                <span className="mt-0.5 block text-slate-500">
                  {PAYMENT_CHANNEL_LABELS[pay.channel] || pay.channel} · {formatDateTime(pay.paidAt)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <strong className={`tabular-nums ${pay.status === 'VOIDED' ? 'text-slate-400 line-through' : 'text-emerald-700'}`}>
                  {formatMoney(toCents(pay.amount))}
                </strong>
                <StatusBadge tone={pay.status === 'VOIDED' ? 'error' : 'success'}>
                  {pay.status === 'VOIDED' ? 'Đã hủy' : 'Đã thu'}
                </StatusBadge>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function ResidenceBreakdownCard({ summary, apartmentSummary, loading = false }) {
  const labelId = useId()
  const total = summary?.total || 0
  const residentRatio = total > 0 ? Math.round(((summary.permanent + summary.temporaryResidence) / total) * 100) : 0

  return (
    <section className="rounded-2xl border border-solid border-slate-200 bg-white p-5 shadow-xs" aria-labelledby="overview-residence-title">
      <div className="flex flex-wrap items-start justify-between gap-3 border-0 border-b border-solid border-slate-100 pb-3.5">
        <div>
          <h2 id="overview-residence-title" className="text-base font-bold text-slate-900">
            Cơ cấu trạng thái lưu trú toàn chung cư
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {!loading && (
              <>Căn hộ đang có cư trú: <strong className="text-slate-800">{apartmentSummary.occupied}/{apartmentSummary.total}</strong></>
            )}
          </p>
        </div>
        <Link to={ROUTES.residents} className="btn btn-primary btn-sm no-underline">
          Rà soát lưu trú &amp; Xuất Excel
        </Link>
      </div>

      {loading ? (
        <p className="mt-4 text-xs text-slate-500" role="status">Đang tổng hợp dữ liệu cư trú…</p>
      ) : (
        <div className="mt-4 space-y-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <label id={labelId} className="font-semibold text-slate-700">
                Tỷ lệ nhân khẩu đang hiện diện (Thường trú + Tạm trú)
              </label>
              <span className="font-bold text-slate-900 tabular-nums">{residentRatio}%</span>
            </div>
            <progress className="overview-progress" max={100} value={residentRatio} aria-labelledby={labelId} />
          </div>

          <div>
            <div className="mb-1.5 flex justify-between gap-2 text-xs font-semibold text-slate-700">
              <span>Tỷ lệ lấp đầy căn hộ đang sử dụng</span>
              <span>{apartmentSummary.occupancyRate}%</span>
            </div>
            <progress className="overview-progress" max={100} value={apartmentSummary.occupancyRate} aria-label="Tỷ lệ lấp đầy căn hộ đang sử dụng" />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-emerald-50/70 px-3 py-2">
              <span className="block text-xs text-emerald-800">Thường trú</span>
              <strong className="text-lg font-extrabold text-emerald-700 tabular-nums">{summary.permanent}</strong>
            </div>
            <div className="rounded-xl bg-blue-50/70 px-3 py-2">
              <span className="block text-xs text-blue-800">Tạm trú</span>
              <strong className="text-lg font-extrabold text-blue-700 tabular-nums">{summary.temporaryResidence}</strong>
            </div>
            <div className="rounded-xl bg-amber-50/70 px-3 py-2">
              <span className="block text-xs text-amber-800">Tạm vắng</span>
              <strong className="text-lg font-extrabold text-amber-800 tabular-nums">{summary.temporaryAbsence}</strong>
            </div>
            <div className="rounded-xl bg-slate-100 px-3 py-2">
              <span className="block text-xs text-slate-600">Chuyển đi / Khác</span>
              <strong className="text-lg font-extrabold text-slate-700 tabular-nums">{summary.movedOut + summary.unassigned}</strong>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

export function ResidentHouseholdOverview({ residentSummary, loading = false, canPay = false, showPayments = true }) {
  const { householdLabel, totalOutstanding, outstandingPeriods, recentPayments } = residentSummary || {}

  return (
    <section className="rounded-2xl border border-solid border-slate-200 bg-white p-5 shadow-xs" aria-labelledby="overview-resident-hh-title">
      <div className="flex flex-wrap items-start justify-between gap-3 border-0 border-b border-solid border-slate-100 pb-3.5">
        <div>
          <h2 id="overview-resident-hh-title" className="text-base font-bold text-slate-900">
            Khoản thu &amp; Giao dịch — {householdLabel}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {loading ? '' : totalOutstanding > 0n
              ? `Tổng công nợ chưa thanh toán: ${formatMoney(totalOutstanding)} (${outstandingPeriods.length} kỳ)`
              : 'Hộ gia đình đã hoàn thành toàn bộ nghĩa vụ phí đã phát hành.'}
          </p>
        </div>
        <Link to={ROUTES.billing} className="btn btn-primary btn-sm no-underline">
          Xem khoản thu
        </Link>
      </div>

      {loading ? (
        <p className="mt-4 text-xs text-slate-500" role="status">Đang tải thông tin hộ gia đình…</p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4">
          <div className="rounded-xl border border-solid border-slate-200 bg-slate-50/60 p-3.5">
            <h3 className="m-0 text-sm font-bold text-slate-600">Các kỳ cần đóng</h3>
            {outstandingPeriods.length === 0 ? (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700">
                <CheckCircleIcon size={15} /> Không còn khoản nợ đọng.
              </p>
            ) : (
              <ul className="mt-2 space-y-2 p-0 list-none m-0">
                {outstandingPeriods.map((entry) => (
                  <li key={entry.period.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>
                      <strong className="text-slate-900">{periodMonthLabel(entry.period)}</strong>
                      <span className="block text-slate-500">Hạn: {formatDate(entry.period.dueDate)}</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="font-bold text-amber-800 tabular-nums">{formatMoney(entry.amount)}</strong>
                      {canPay && (
                        <Link
                          to={`${ROUTES.billing}?ky=${encodeURIComponent(entry.period.code)}&pay=1`}
                          className="btn btn-primary btn-sm no-underline"
                        >
                          <QrCodeIcon size={13} />
                          Thanh toán QR
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {showPayments && (
            <div className="rounded-xl border border-solid border-slate-200 bg-slate-50/60 p-3.5">
              <h3 className="m-0 text-sm font-bold text-slate-600">Thanh toán gần đây</h3>
              {!recentPayments?.length ? (
                <p className="mt-2 text-xs text-slate-500">Chưa phát sinh lịch sử nộp tiền.</p>
              ) : (
                <ul className="mt-2 space-y-2 p-0 list-none m-0">
                  {recentPayments.map((pay) => (
                    <li key={pay.id} className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate font-mono text-slate-900" title={pay.paymentNo}>
                          {pay.paymentNo}
                        </strong>
                        <span className="block text-slate-500">{formatDateTime(pay.paidAt)}</span>
                      </span>
                      <strong className="font-bold text-emerald-700 tabular-nums">{formatMoney(toCents(pay.amount))}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

export function QuickActionsPanel({ links = [] }) {
  if (!links.length) return null

  const iconMap = {
    apartments: ApartmentIcon,
    residents: UsersIcon,
    residenceChanges: CalendarIcon,
    billing: ReceiptIcon,
    payments: CreditCardIcon,
    reports: BarChartIcon,
    auditLogs: ClockIcon,
    adhocFees: WalletIcon,
    users: ShieldCheckIcon,
    family: HomeIcon,
  }

  return (
    <section className="rounded-2xl border border-solid border-slate-200 bg-white p-5 shadow-xs" aria-labelledby="quick-actions-title">
      <h2 id="quick-actions-title" className="text-base font-bold text-slate-900">
        Thao tác nhanh
      </h2>
      <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1">
        {links.map((item) => {
          const Icon = iconMap[item.key] || ApartmentIcon
          return (
            <Link
              key={item.to}
              to={item.to}
              className="flex min-w-0 items-center gap-3 rounded-lg px-1 py-2.5 text-sm font-semibold text-slate-800 no-underline transition-colors hover:bg-blue-50 hover:text-blue-700"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700" aria-hidden="true">
                <Icon size={18} />
              </span>
              <span className="min-w-0 flex-1">{item.title}</span>
              <ArrowRightIcon size={16} className="shrink-0 text-slate-400" />
            </Link>
          )
        })}
      </div>
    </section>
  )
}
