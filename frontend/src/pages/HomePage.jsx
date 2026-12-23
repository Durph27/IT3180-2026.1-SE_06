import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { ROUTES } from '../routes'
import { formatDate, formatMoney, STAFF_ROLES } from '../utils/billingUtils'
import { todayInVietnam } from '../residents/validation'
import { getAllApartmentsApi } from '../api/apartments'
import { getBillingPeriodsApi, getFeeTypesApi, getInvoicesApi, getOpenInvoicesApi } from '../api/billing'
import { getAllHouseholdsApi } from '../api/households'
import { getMaintenanceFundsApi } from '../api/maintenance'
import { getAllPaymentsApi } from '../api/payments'
import { getAllResidenceChangesApi, getResidenceChangesApi } from '../api/residenceChanges'
import { getAllHouseholdMembersHistoryApi, getAllOccupanciesHistoryApi, getAllResidentsApi } from '../api/residents'
import { getRolesApi, getAllUsersApi } from '../api/users'
import { buildResidentDirectory, summarizeResidentDirectory } from '../utils/residentDirectoryUtils'
import {
  formatHouseholdDisplayLabel,
  summarizeApartments,
  summarizeBillingOverview,
  summarizeResidentOverview,
} from '../utils/overviewUtils'
import { AccountOverview, OverviewMetric } from '../components/OverviewStats'
import './overview.css'
import DueDateAlertBanner from '../components/DueDateAlertBanner'
import {
  BillingProgressCard,
  PendingResidenceChangesCard,
  QuickActionsPanel,
  RecentPaymentsCard,
  ResidenceBreakdownCard,
  ResidentHouseholdOverview,
} from '../components/OverviewPanels'
import {
  ApartmentIcon,
  CalendarIcon,
  CheckCircleIcon,
  CreditCardIcon,
  ReceiptIcon,
  RefreshIcon,
  ShieldCheckIcon,
  UsersIcon,
  WalletIcon,
} from '../components/Icons'

// Keep successful panels usable when one of the independent requests fails.
async function collect(requests, failures) {
  const entries = await Promise.all(Object.entries(requests).map(async ([key, request]) => {
    try {
      return [key, await request]
    } catch {
      failures.add(key)
      return [key, []]
    }
  }))
  return Object.fromEntries(entries)
}

export default function HomePage() {
  const { user, roles, householdIds, hasPermission, hasRole } = useAuth()
  const [selectedHousehold, setSelectedHousehold] = useState('')
  const [refreshTick, setRefreshTick] = useState(0)
  const [loaded, setLoaded] = useState(null)

  const buildingWide = STAFF_ROLES.some(hasRole)
  const ownHousehold = !buildingWide && hasRole('RESIDENT')
  const householdId = ownHousehold
    ? (householdIds.includes(selectedHousehold) ? selectedHousehold : householdIds[0])
    : undefined
  const scope = ownHousehold ? { householdId } : undefined
  const roleName =
    roles
      .map((role) => (typeof role === 'string' ? role : role?.name || role?.code))
      .filter(Boolean)
      .join(', ') || 'Chưa có vai trò'

  const isAdminOnly = hasRole('ADMIN') && !hasRole('MANAGER') && !hasRole('ACCOUNTANT') && !hasRole('AUTHORITY')
  const isAuthorityOnly = hasRole('AUTHORITY') && !hasRole('ADMIN') && !hasRole('MANAGER') && !hasRole('ACCOUNTANT')
  const isAccountantOnly = hasRole('ACCOUNTANT') && !hasRole('ADMIN') && !hasRole('MANAGER')

  const canViewApartments = hasPermission('apartment.read', scope)
  const canViewHouseholds = hasPermission('household.read', scope)
  const canViewResidents = hasPermission('resident.read', scope)
  const canViewOccupancies = hasPermission('occupancy.read', scope)
  const canViewChanges = hasPermission('residence-change.read', scope)
  const canApproveChanges = buildingWide && hasPermission('residence-change.approve')
  const canViewBilling = hasPermission('invoice.read', scope) && hasPermission('billing-period.read', scope)
  const canGenerateInvoices = buildingWide && hasPermission('invoice.generate')
  const canViewPayments = hasPermission('payment.read', scope)
  const canRecordPayment = buildingWide && hasPermission('payment.record')
  const canViewMaintenance = buildingWide && hasPermission('maintenance-fund.read')
  const canViewVoluntary = buildingWide && hasPermission('campaign.read')
  const canManageUsers = buildingWide && hasPermission('user.read')
  const canReadRoles = buildingWide && hasPermission('role.read')

  const canViewFeeTypes = ownHousehold && hasPermission('fee-type.read', scope)
  const shouldLoadData = buildingWide || (ownHousehold && Boolean(householdId))
  const loadKey = JSON.stringify([
    user?.id, buildingWide, householdId, refreshTick, isAdminOnly, isAuthorityOnly, isAccountantOnly,
    canViewApartments, canViewHouseholds, canViewResidents, canViewOccupancies, canViewChanges,
    canApproveChanges, canViewBilling, canViewPayments, canViewMaintenance, canManageUsers,
    canReadRoles, canViewFeeTypes,
  ])
  const isLoaded = loaded?.key === loadKey
  const loading = shouldLoadData && !isLoaded

  useEffect(() => {
    if (!shouldLoadData) return undefined
    const controller = new AbortController()
    const { signal } = controller

    const failures = new Set()

    async function load() {
      const changesQuery = { sort: 'effectiveFrom,desc', size: 5 }
      const needsResidence = !isAccountantOnly && !isAdminOnly
      const shared = {
        apartments: needsResidence && canViewApartments ? getAllApartmentsApi({ signal }) : [],
        households: needsResidence && canViewHouseholds ? getAllHouseholdsApi(signal) : [],
        occupancies: (isAuthorityOnly || householdId) && canViewOccupancies ? getAllOccupanciesHistoryApi(signal) : [],
        periods: canViewBilling ? getBillingPeriodsApi(signal) : [],
        payments: canViewPayments ? getAllPaymentsApi(householdId ? { householdId } : {}, signal) : [],
      }

      if (householdId) {
        const data = await collect({
          ...shared,
          members: canViewResidents ? getAllHouseholdMembersHistoryApi(householdId, signal) : [],
          openInvoices: canViewBilling ? getOpenInvoicesApi({ householdId }, signal) : [],
          feeTypes: canViewFeeTypes ? getFeeTypesApi(signal) : [],
          changePage: canViewChanges ? getResidenceChangesApi({ ...changesQuery, householdId }, signal) : null,
          pendingPage: canViewChanges
            ? getResidenceChangesApi({ householdId, status: 'PENDING', size: 1 }, signal)
            : null,
        }, failures)
        if (!signal.aborted) setLoaded({ key: loadKey, mode: 'resident', failures, ...data })
        return
      }

      const data = await collect({
        ...shared,
        residents: needsResidence && canViewResidents ? getAllResidentsApi(signal) : [],
        changePage: canViewChanges && canApproveChanges
          ? getResidenceChangesApi({ ...changesQuery, status: 'PENDING' }, signal)
          : null,
        approvedChangesForDir: isAuthorityOnly && canViewChanges
          ? getAllResidenceChangesApi({ status: 'APPROVED', sort: changesQuery.sort }, signal)
          : [],
        maintenanceFunds: canViewMaintenance ? getMaintenanceFundsApi(signal) : [],
        users: isAdminOnly && canManageUsers ? getAllUsersApi(signal) : [],
        systemRoles: isAdminOnly && canReadRoles ? getRolesApi(signal) : [],
      }, failures)
      if (signal.aborted) return

      const { currentPeriod } = summarizeBillingOverview({ periods: data.periods })
      const details = await collect({
        invoices: currentPeriod ? getInvoicesApi({ periodId: currentPeriod.id }, signal) : [],
        memberLists: isAuthorityOnly && canViewHouseholds && canViewResidents
          ? Promise.all(data.households.map((hh) => getAllHouseholdMembersHistoryApi(hh.id, signal)))
          : [],
      }, failures)
      if (!signal.aborted) {
        setLoaded({
          key: loadKey, mode: 'staff', failures, ...data,
          invoices: details.invoices, memberships: details.memberLists.flat(),
        })
      }
    }

    load()
    return () => controller.abort()
  }, [
    shouldLoadData,
    loadKey,
    isAccountantOnly,
    householdId,
    isAdminOnly,
    isAuthorityOnly,
    canViewApartments,
    canViewHouseholds,
    canViewResidents,
    canViewOccupancies,
    canViewChanges,
    canViewBilling,
    canApproveChanges,
    canViewPayments,
    canViewMaintenance,
    canViewVoluntary,
    canManageUsers,
    canReadRoles,
    canViewFeeTypes,
  ])

  const apartmentSummary = useMemo(
    () => (isLoaded && loaded.mode === 'staff' ? summarizeApartments(loaded.apartments) : summarizeApartments([])),
    [isLoaded, loaded]
  )

  const directoryData = isLoaded && isAuthorityOnly ? loaded : null
  const residenceBreakdown = useMemo(() => {
    if (!directoryData?.residents.length) {
      return { total: 0, permanent: 0, temporaryResidence: 0, temporaryAbsence: 0, movedOut: 0, unassigned: 0 }
    }
    const directory = buildResidentDirectory({
      residents: directoryData.residents,
      households: directoryData.households,
      memberships: directoryData.memberships,
      occupancies: directoryData.occupancies,
      apartments: directoryData.apartments,
      residenceChanges: directoryData.approvedChangesForDir,
      at: todayInVietnam(),
    })
    return summarizeResidentDirectory(directory)
  }, [directoryData])

  const billingSummary = useMemo(() => {
    if (!isLoaded || loaded.mode !== 'staff') {
      return summarizeBillingOverview({})
    }
    return summarizeBillingOverview({
      periods: loaded.periods,
      invoices: loaded.invoices,
      payments: loaded.payments,
      maintenanceFunds: loaded.maintenanceFunds,
    })
  }, [isLoaded, loaded])

  const residentSummary = useMemo(() => {
    if (!isLoaded || loaded.mode !== 'resident') return null
    return summarizeResidentOverview({
      householdId,
      households: loaded.households,
      occupancies: loaded.occupancies,
      apartments: loaded.apartments,
      members: loaded.members,
      openInvoices: loaded.openInvoices,
      periods: loaded.periods,
      feeTypes: loaded.feeTypes,
      residenceChanges: loaded.changePage?.content || [],
      payments: loaded.payments,
    })
  }, [isLoaded, loaded, householdId])

  const adminStats = useMemo(() => {
    if (!isLoaded || loaded.mode !== 'staff') {
      return { totalUsers: 0, activeUsers: 0, lockedUsers: 0, roleCount: 0 }
    }
    const users = loaded.users
    const totalUsers = users.length
    const activeUsers = users.filter((u) => u.status === 'ACTIVE').length
    const lockedUsers = users.filter((u) => u.status === 'LOCKED').length
    const roleCount = Array.isArray(loaded.systemRoles) ? loaded.systemRoles.length : 0
    return { totalUsers, activeUsers, lockedUsers, roleCount }
  }, [isLoaded, loaded])

  const quickLinks = [
    canApproveChanges && canViewChanges && ['residenceChanges', 'Tạm trú, tạm vắng'],
    canManageUsers && isAdminOnly && ['users', 'Quản lý tài khoản'],
    hasPermission('audit.read') && ['auditLogs', 'Nhật ký kiểm toán'],
    canViewResidents && canViewHouseholds && buildingWide &&
      ['residents', isAuthorityOnly ? 'Rà soát lưu trú & Xuất Excel' : 'Nhân khẩu & Lưu trú'],
    canViewBilling && ['billing', ownHousehold ? 'Khoản thu của hộ' : 'Thu phí'],
    canViewPayments && ['payments', ownHousehold ? 'Lịch sử nộp tiền' : 'Sổ thu tiền'],
    buildingWide && (hasPermission('report.revenue') || hasPermission('report.debts') || hasPermission('report.contributions')) &&
      ['reports', 'Báo cáo tài chính'],
    canViewMaintenance && ['adhocFees', 'Quỹ & đóng góp'],
    canViewVoluntary && ['voluntaryFunds', 'Quỹ tự nguyện'],
    canViewApartments && buildingWide && ['apartments', 'Hồ sơ căn hộ'],
    canViewChanges && !canApproveChanges && ['residenceChanges', 'Tạm trú, tạm vắng'],
    ownHousehold && householdId && canViewHouseholds && ['family', 'Hộ gia đình'],
    canManageUsers && !isAdminOnly && ['users', 'Quản lý tài khoản'],
  ].filter(Boolean).map(([key, title]) => ({ key, title, to: ROUTES[key] }))

  const openHouseholdCount = isLoaded && loaded.mode === 'staff'
    ? loaded.households.filter((h) => !h.closedAt).length
    : 0
  const residentTotalCount = isLoaded && loaded.mode === 'staff' ? loaded.residents.length : 0
  const pendingChangeTotal = isLoaded
    ? (ownHousehold ? loaded.pendingPage : loaded.changePage)?.totalElements ?? 0
    : 0
  const failed = (...keys) => isLoaded && keys.some((key) => loaded.failures.has(key))
  const noUsers = !canManageUsers || failed('users')
  const noBilling = !canViewBilling || failed('periods', 'invoices', 'openInvoices')
  const noDirectory = !canViewApartments || !canViewResidents || !canViewHouseholds || !canViewChanges || !canViewOccupancies ||
    failed('residents', 'memberLists', 'households', 'occupancies', 'approvedChangesForDir', 'apartments')
  const noHouseholdBilling = noBilling || failed('feeTypes')
  const noMaintenance = !canViewMaintenance || failed('maintenanceFunds')
  const noPayments = !canViewPayments || failed('payments')
  const dueLabel = residentSummary?.earliestDuePeriod
    ? formatDate(residentSummary.earliestDuePeriod.period.dueDate)
    : residentSummary?.totalOutstanding > 0n ? 'Chưa có hạn nộp' : 'Đã hoàn thành'

  return (
    <div className="overview">
      <header className="overview-heading">
        <div className="min-w-0">
          <h1>Xin chào, {user?.displayName || user?.username || 'Bạn'}!</h1>
          <p>{isAdminOnly ? 'Quản trị hệ thống' : `${roleName} · ${ownHousehold ? 'Hộ gia đình của bạn' : 'Toàn chung cư'}`}</p>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          {ownHousehold && householdId && (
            <>
              <label htmlFor="dashboard-household" className="sr-only">Hộ gia đình đang xem</label>
              <select
                id="dashboard-household"
                className="form-control"
                value={householdId}
                onChange={(event) => setSelectedHousehold(event.target.value)}
              >
                {householdIds.map((id) => (
                  <option key={id} value={id}>
                    {isLoaded && loaded.mode === 'resident'
                      ? formatHouseholdDisplayLabel(id, loaded.households, loaded.occupancies, loaded.apartments)
                      : `Hộ ${id}`}
                  </option>
                ))}
              </select>
            </>
          )}
          {shouldLoadData && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setRefreshTick((v) => v + 1)}
              disabled={loading}
            >
              <RefreshIcon size={16} />
              <span>Làm mới</span>
            </button>
          )}
        </div>
      </header>

      {ownHousehold && householdIds.length === 0 && (
        <p className="alert alert-info" role="status">
          Tài khoản chưa được liên kết với hộ gia đình. Liên hệ Ban quản trị để cập nhật thông tin.
        </p>
      )}

      {isLoaded && loaded.failures.size > 0 && (
        <p role="alert" className="alert alert-error">
          Một số dữ liệu chưa tải được. Chọn “Làm mới” để thử lại.
        </p>
      )}

      {ownHousehold && !noHouseholdBilling && residentSummary?.dueAlerts?.length > 0 && (
        <DueDateAlertBanner alerts={residentSummary.dueAlerts} />
      )}

      {/* Role-targeted KPI Strip */}
      {buildingWide && isAdminOnly && (
        <section className="overview-metrics" aria-label="Chỉ số quản trị hệ thống">
          <OverviewMetric unavailable={noUsers} label="Tổng tài khoản" value={loading ? '…' : adminStats.totalUsers} icon={UsersIcon} />
          <OverviewMetric unavailable={noUsers} label="Đang hoạt động" value={loading ? '…' : adminStats.activeUsers} icon={CheckCircleIcon} tone="success" />
          <OverviewMetric
            unavailable={noUsers}
            label="Đã khóa"
            value={loading ? '…' : adminStats.lockedUsers}
            icon={ShieldCheckIcon}
            tone={adminStats.lockedUsers > 0 ? 'warning' : 'default'}
          />
          <OverviewMetric unavailable={!canReadRoles || failed('systemRoles')} label="Vai trò hệ thống" value={loading ? '…' : adminStats.roleCount} icon={ShieldCheckIcon} />
        </section>
      )}

      {buildingWide && isAuthorityOnly && (
        <section className="overview-metrics" aria-label="Chỉ số cư trú">
          <OverviewMetric unavailable={!canViewResidents || failed('residents')} label="Tổng nhân khẩu" value={loading ? '…' : residentTotalCount} icon={UsersIcon} />
          <OverviewMetric unavailable={noDirectory} label="Đang thường trú" value={loading ? '…' : residenceBreakdown.permanent} icon={CheckCircleIcon} tone="success" />
          <OverviewMetric unavailable={noDirectory} label="Đang tạm trú" value={loading ? '…' : residenceBreakdown.temporaryResidence} icon={CalendarIcon} />
          <OverviewMetric
            unavailable={noDirectory}
            label="Tạm vắng / Chuyển đi"
            value={loading ? '…' : residenceBreakdown.temporaryAbsence + residenceBreakdown.movedOut}
            icon={ApartmentIcon}
            tone={residenceBreakdown.temporaryAbsence > 0 ? 'warning' : 'default'}
          />
        </section>
      )}

      {buildingWide && isAccountantOnly && (
        <section className="overview-metrics" aria-label="Chỉ số tài chính kế toán">
          <OverviewMetric
            unavailable={noBilling}
            label={billingSummary.currentPeriod ? `Phải thu (${billingSummary.currentPeriod.code})` : 'Tổng phải thu'}
            value={loading ? '…' : formatMoney(billingSummary.reconciliation.totalInvoiceAmount)}
            icon={ReceiptIcon}
          />
          <OverviewMetric
            unavailable={noBilling}
            label="Đã thu kỳ hiện tại"
            value={loading ? '…' : formatMoney(billingSummary.reconciliation.totalPaid)}
            icon={CreditCardIcon}
            tone="success"
          />
          <OverviewMetric
            unavailable={noBilling}
            label="Công nợ còn lại"
            value={loading ? '…' : formatMoney(billingSummary.reconciliation.totalOutstanding)}
            icon={CalendarIcon}
            tone={billingSummary.reconciliation.totalOutstanding > 0n ? 'warning' : 'default'}
          />
          <OverviewMetric
            unavailable={noMaintenance}
            label="Số dư Quỹ bảo trì"
            value={loading ? '…' : formatMoney(billingSummary.maintenanceSummary.totalBalance)}
            icon={WalletIcon}
          />
        </section>
      )}

      {buildingWide && !isAuthorityOnly && !isAccountantOnly && !isAdminOnly && (
        <section className="overview-metrics" aria-label="Chỉ số điều hành chung cư">
          <OverviewMetric
            unavailable={!canViewApartments || failed('apartments')}
            label="Căn hộ có cư trú"
            value={loading ? '…' : `${apartmentSummary.occupied}/${apartmentSummary.total}`}
            icon={ApartmentIcon}
          />
          <OverviewMetric
            unavailable={!canViewResidents || !canViewHouseholds || failed('households', 'residents')}
            label="Nhân khẩu / Hộ mở"
            value={loading ? '…' : `${residentTotalCount} / ${openHouseholdCount}`}
            icon={UsersIcon}
          />
          <OverviewMetric
            unavailable={!canViewChanges || !canApproveChanges || failed('changePage')}
            label="Đơn cư trú chờ duyệt"
            value={loading ? '…' : pendingChangeTotal}
            icon={CalendarIcon}
            tone={pendingChangeTotal > 0 ? 'warning' : 'default'}
          />
          <OverviewMetric
            unavailable={noBilling}
            label={billingSummary.currentPeriod ? `Đã thu (${billingSummary.currentPeriod.code})` : 'Đã thu kỳ này'}
            value={loading ? '…' : `${billingSummary.collectionPercent}%`}
            icon={ReceiptIcon}
            tone={billingSummary.collectionPercent >= 100 ? 'success' : 'default'}
          />
        </section>
      )}

      {ownHousehold && householdId && (
        <section className="overview-metrics" aria-label="Chỉ số hộ gia đình">
          <OverviewMetric
            unavailable={noBilling}
            label="Cần thanh toán"
            value={loading ? '…' : formatMoney(residentSummary?.totalOutstanding || 0n)}
            icon={ReceiptIcon}
            tone={(residentSummary?.totalOutstanding || 0n) > 0n ? 'warning' : 'success'}
          />
          <OverviewMetric
            unavailable={noHouseholdBilling}
            label="Hạn nộp gần nhất"
            value={loading ? '…' : dueLabel}
            icon={CalendarIcon}
          />
          <OverviewMetric
            unavailable={!canViewResidents || failed('members')}
            label="Thành viên hộ"
            value={loading ? '…' : residentSummary?.activeMemberCount || 0}
            icon={UsersIcon}
          />
          <OverviewMetric
            unavailable={!canViewChanges || failed('pendingPage')}
            label="Đơn biến động chờ duyệt"
            value={loading ? '…' : pendingChangeTotal}
            icon={CheckCircleIcon}
          />
        </section>
      )}

      {/* Primary Two-Column Operational Workspace */}
      <div className="overview-content">
        <div className="flex min-w-0 flex-col gap-5">
          {buildingWide && isAdminOnly && !noUsers && (
            <AccountOverview stats={adminStats} loading={loading} />
          )}

          {buildingWide && isAuthorityOnly && (
            <>
              {!noDirectory && (
                <ResidenceBreakdownCard
                  summary={residenceBreakdown}
                  apartmentSummary={apartmentSummary}
                  loading={loading}
                />
              )}
              {canViewChanges && !failed('approvedChangesForDir') && (
                <PendingResidenceChangesCard
                  changes={isLoaded ? loaded.approvedChangesForDir.slice(0, 5) : []}
                  mode="approved"
                  loading={loading}
                />
              )}
            </>
          )}

          {buildingWide && !isAuthorityOnly && !isAdminOnly && (
            <>
              {!noBilling && (
                <BillingProgressCard
                  billingSummary={billingSummary}
                  loading={loading}
                  canGenerate={canGenerateInvoices}
                  canRecordPayment={canRecordPayment && canViewPayments}
                />
              )}
              {canApproveChanges && canViewChanges && !failed('changePage') && (
                <PendingResidenceChangesCard
                  changes={isLoaded ? loaded.changePage?.content || [] : []}
                  totalCount={pendingChangeTotal}
                  mode="pending"
                  loading={loading}
                />
              )}
              {!noPayments && (
                <RecentPaymentsCard
                  paymentSummary={billingSummary.paymentSummary}
                  maintenanceSummary={billingSummary.maintenanceSummary}
                  showMaintenance={!noMaintenance}
                  loading={loading}
                />
              )}
            </>
          )}

          {ownHousehold && householdId && (
            <>
              {!noHouseholdBilling && (
                <ResidentHouseholdOverview
                  residentSummary={residentSummary}
                  loading={loading}
                  canPay={hasPermission('payment-intent.create', scope)}
                  showPayments={!noPayments}
                />
              )}
              {canViewChanges && !failed('changePage') && (
                <PendingResidenceChangesCard
                  changes={residentSummary?.recentChanges || []}
                  mode="household"
                  loading={loading}
                />
              )}
            </>
          )}
        </div>

        <QuickActionsPanel links={quickLinks} />
      </div>
    </div>
  )
}
