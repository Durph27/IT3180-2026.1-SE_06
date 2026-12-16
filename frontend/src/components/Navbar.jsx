import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { useAuth } from '../hooks/useAuth'
import { ROUTES } from '../routes'
import { STAFF_ROLES } from '../utils/billingUtils'
import { placeOptionLabel, useHouseholdPlaces } from '../hooks/useHouseholdPlaces'
import TicketFormModal from './tickets/TicketFormModal'
import { dataCorrectionTitle } from '../utils/ticketValidation'
import { AlertCircleIcon, ApartmentIcon, BarChartIcon, BellIcon, BuildingIcon, CalendarIcon, CarIcon, ClockIcon, CreditCardIcon, HomeIcon, MessageSquareIcon, MoonLogoIcon, ReceiptIcon, ReceiptTaxIcon, ShieldCheckIcon, UsersIcon, WalletIcon, ZapIcon } from './Icons'

const GROUP_LABEL = 'mb-2 px-3 text-[11px] font-bold uppercase tracking-wider text-slate-500'

function navItemClass(isActive, attention) {
  const background = isActive ? 'bg-(--primary-light)' : 'bg-transparent hover:bg-slate-100'
  const color = attention ? 'text-red-700' : isActive ? 'text-(--primary)' : 'text-slate-600 hover:text-slate-900'
  const weight = attention ? 'font-extrabold' : isActive ? 'font-semibold' : 'font-medium'
  return `flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm no-underline transition-colors focus-visible:outline-2 focus-visible:outline-(--primary) ${weight} ${background} ${color}`
}

function NavItem({ to, label, icon: Icon, onNavigate, attention = '' }) {
  return (
    <NavLink to={to} onClick={onNavigate} className={({ isActive }) => navItemClass(isActive, attention)}>
      <Icon size={18} className="shrink-0" />
      <span className="min-w-0">{label}{attention && <span className="sr-only"> ({attention})</span>}</span>
    </NavLink>
  )
}

export default function Navbar({ onNavigate, isOpen = false, onClose, hasUnpaidBills = false }) {
  const { householdIds, hasRole, hasPermission } = useAuth()
  const navRef = useRef(null)
  const canReadResidents = [undefined, ...householdIds].some((householdId) => hasPermission('resident.read', { householdId }) && hasPermission('household.read', { householdId }))
  const canReadResidenceChanges = [undefined, ...householdIds].some((householdId) => hasPermission('residence-change.read', { householdId }))
  const canReadBilling = [undefined, ...householdIds].some((householdId) => hasPermission('invoice.read', { householdId }) && hasPermission('billing-period.read', { householdId }))
  const canReadPayments = [undefined, ...householdIds].some((householdId) => hasPermission('payment.read', { householdId }))
  const showFamily = hasRole('RESIDENT') && hasPermission('household.read', { householdId: householdIds[0] })
  const showTickets = hasRole('RESIDENT')
    ? householdIds.some((householdId) => hasPermission('ticket.read', { householdId }))
    : hasPermission('ticket.handle') && hasPermission('ticket.read')
  const canViewApartments = hasPermission('apartment.read')
  // Building-wide only: residents see their own vehicles on "Hộ gia đình".
  const canViewVehicles = hasPermission('vehicle.read')
  const isStaff = STAFF_ROLES.some((role) => hasRole(role))
  // Residents read fee types only to classify their bills; the price list is a staff page.
  const canViewFees = isStaff && hasPermission('fee-type.read') && hasPermission('fee-rate.read')
  // Maintenance rounds and voluntary campaigns: money collected per round, not every month.
  const canViewAdhoc = isStaff
    && (hasPermission('maintenance-fund.read') || hasPermission('maintenance-round.read') || hasPermission('campaign.read'))
  // Pass-through utilities are building-wide: a resident sees their bills as lines of their own invoices.
  const canViewUtilities = isStaff && hasPermission('provider.read')
  const canViewReports = isStaff
    && (hasPermission('report.revenue') || hasPermission('report.debts') || hasPermission('report.contributions'))
  const showHistory = hasRole('ADMIN') && hasPermission('notice.delivery.read')
  const canManageUsers = hasPermission('user.read')
  const canReadAudit = hasPermission('audit.read')
  const reportHouseholds = hasRole('RESIDENT') ? householdIds.filter((householdId) => hasPermission('ticket.write', { householdId })) : []
  const itemProps = { onNavigate }
  const navigate = useNavigate()
  const [reporting, setReporting] = useState(false)
  // Apartment labels are only needed once the form is open.
  const places = useHouseholdPlaces(reportHouseholds, reporting)

  const openReport = () => {
    onNavigate?.()
    setReporting(true)
  }

  // The drawer is only ever open below the lg breakpoint; move keyboard users into it.
  useEffect(() => {
    if (isOpen) navRef.current?.querySelector('a')?.focus()
  }, [isOpen])

  return (
    <>
      {isOpen && <button type="button" aria-label="Đóng menu điều hướng" className="fixed inset-0 z-30 cursor-pointer border-0 bg-slate-900/40 lg:hidden" onClick={onClose} />}
      <aside
        id="app-sidebar"
        // Visibility only animates while closing: it must flip immediately on open so focus can land in the drawer.
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white duration-200 motion-reduce:transition-none lg:visible lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${isOpen ? 'visible translate-x-0 transition-transform' : 'invisible -translate-x-full transition-[transform,visibility]'}`}
      >
        <Link to={ROUTES.overview} onClick={onNavigate} className="flex min-h-16 w-full items-center gap-3 border-0 border-b border-solid border-slate-200 bg-transparent px-5 text-left no-underline" aria-label="BlueMoon – về trang tổng quan">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-(--primary) text-white"><MoonLogoIcon size={20} /></span>
          <span className="flex min-w-0 flex-col">
            <span className="text-lg leading-tight font-extrabold tracking-tight text-slate-900">BlueMoon</span>
            <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">Fee Management</span>
          </span>
        </Link>

        <nav ref={navRef} className="flex flex-1 flex-col gap-6 overflow-y-auto p-3" aria-label="Điều hướng chính">
          <div>
            <p className={GROUP_LABEL}>Nghiệp vụ</p>
            <div className="flex flex-col gap-1">
              <NavItem to={ROUTES.overview} label="Tổng quan" icon={BuildingIcon} {...itemProps} />
              {canViewApartments && <NavItem to={ROUTES.apartments} label="Căn hộ" icon={ApartmentIcon} {...itemProps} />}
              {canReadResidents && <NavItem to={ROUTES.residents} label="Nhân khẩu" icon={UsersIcon} {...itemProps} />}
              {canReadResidenceChanges && <NavItem to={ROUTES.residenceChanges} label="Tạm trú, tạm vắng" icon={CalendarIcon} {...itemProps} />}
              {canViewVehicles && <NavItem to={ROUTES.vehicles} label="Phương tiện" icon={CarIcon} {...itemProps} />}
              {canReadBilling && <NavItem to={ROUTES.billing} label={isStaff ? 'Đợt thu' : 'Khoản thu'} icon={ReceiptIcon} attention={hasUnpaidBills ? 'còn khoản chưa đóng' : ''} {...itemProps} />}
              {canViewFees && <NavItem to={ROUTES.fixedFees} label="Phí định kỳ" icon={ReceiptTaxIcon} {...itemProps} />}
              {canViewAdhoc && <NavItem to={ROUTES.adhocFees} label="Phí phát sinh" icon={WalletIcon} {...itemProps} />}
              {canViewUtilities && <NavItem to={ROUTES.utilities} label="Thu hộ" icon={ZapIcon} {...itemProps} />}
              {canReadPayments && <NavItem to={ROUTES.payments} label="Sổ thu tiền" icon={CreditCardIcon} {...itemProps} />}
              {canViewReports && <NavItem to={ROUTES.reports} label="Báo cáo tài chính" icon={BarChartIcon} {...itemProps} />}
              {showFamily && <NavItem to={ROUTES.family} label="Hộ gia đình" icon={HomeIcon} {...itemProps} />}
              {showTickets && <NavItem to={ROUTES.tickets} label="Phản ánh" icon={MessageSquareIcon} {...itemProps} />}
            </div>
          </div>
          {(canManageUsers || showHistory || canReadAudit) && (
            <div>
              <p className={GROUP_LABEL}>Quản trị</p>
              <div className="flex flex-col gap-1">
                {showHistory && <NavItem to={ROUTES.sentNotices} label="Thông báo đã gửi" icon={BellIcon} {...itemProps} />}
                {canManageUsers && <NavItem to={ROUTES.users} label="Quản lý tài khoản" icon={ShieldCheckIcon} {...itemProps} />}
                {canReadAudit && <NavItem to={ROUTES.auditLogs} label="Nhật ký kiểm toán" icon={ClockIcon} {...itemProps} />}
              </div>
            </div>
          )}
        </nav>
        {reportHouseholds.length > 0 && (
          <div className="shrink-0 border-0 border-t border-solid border-slate-200 p-3">
            <button
              type="button"
              onClick={openReport}
              className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg border-0 bg-transparent px-3 text-left text-sm font-semibold text-amber-800 transition-colors hover:bg-amber-50 focus-visible:outline-2 focus-visible:outline-(--primary)"
            >
              <AlertCircleIcon size={18} className="shrink-0" />
              <span className="min-w-0">Báo sai sót</span>
            </button>
          </div>
        )}
      </aside>
      {/* Outside the aside: the mobile drawer turns invisible on close, and the dialog would inherit it. */}
      {reporting && (
        <TicketFormModal
          households={reportHouseholds.map((id, index) => ({ id, label: placeOptionLabel(places, id, index, reportHouseholds.length) }))}
          initialCategory="DATA_CORRECTION"
          initialTitle={dataCorrectionTitle()}
          onClose={() => setReporting(false)}
          onCreated={(ticket) => navigate(ROUTES.tickets, { state: { notice: `Đã gửi "${ticket.title}". Ban quản trị sẽ kiểm tra và phản hồi.` } })}
        />
      )}
    </>
  )
}
