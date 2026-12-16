export const auditActions = {
  INSERT: 'Thêm mới', UPDATE: 'Cập nhật', DELETE: 'Xóa',
  POST: 'Gửi lệnh', PUT: 'Thay thế', PATCH: 'Cập nhật', GATEWAY_SETTLE: 'Đối soát cổng thanh toán',
}

// The trigger stores model names. Historical requests store the first URL segment.
export const auditEntities = {
  AppUser: 'Tài khoản', Role: 'Vai trò', Permission: 'Quyền', UserRole: 'Vai trò tài khoản',
  RolePermission: 'Quyền của vai trò', Building: 'Tòa nhà', Apartment: 'Căn hộ', Household: 'Hộ gia đình',
  HouseholdApartment: 'Cư trú', Resident: 'Nhân khẩu', HouseholdMember: 'Thành viên hộ',
  ResidenceChange: 'Biến động cư trú', Vehicle: 'Phương tiện', FeeType: 'Loại phí', FeeRate: 'Đơn giá',
  BillingPeriod: 'Đợt thu', Invoice: 'Bảng kê', InvoiceLine: 'Dòng bảng kê',
  ContributionCampaign: 'Đợt đóng góp', Contribution: 'Đóng góp', PaymentIntent: 'Yêu cầu thanh toán',
  PaymentIntentItem: 'Khoản thanh toán', PaymentEvent: 'Sự kiện thanh toán', Payment: 'Giao dịch',
  PaymentAllocation: 'Phân bổ thanh toán', Receipt: 'Biên lai', MaintenanceFund: 'Quỹ bảo trì',
  MaintenanceRound: 'Đợt bảo trì', MaintenanceAllocation: 'Phân bổ bảo trì', MaintenanceExpense: 'Chi bảo trì',
  Provider: 'Nhà cung cấp', ServiceSubscription: 'Đăng ký dịch vụ', UtilityBill: 'Hóa đơn thu hộ',
  Reconciliation: 'Đối soát', ReconciliationItem: 'Dòng đối soát', Ticket: 'Phản ánh',
  TicketUpdate: 'Cập nhật phản ánh', TicketAttachment: 'Tệp đính kèm',
}
const legacyModels = {
  users: 'AppUser', roles: 'Role', permissions: 'Permission', buildings: 'Building',
  apartments: 'Apartment', households: 'Household', occupancies: 'HouseholdApartment',
  residents: 'Resident', 'residence-changes': 'ResidenceChange', vehicles: 'Vehicle',
  'fee-types': 'FeeType', 'fee-rates': 'FeeRate', 'billing-periods': 'BillingPeriod',
  invoices: 'Invoice', 'invoice-lines': 'InvoiceLine', 'contribution-campaigns': 'ContributionCampaign',
  contributions: 'Contribution', 'payment-intents': 'PaymentIntent', payments: 'Payment',
  'maintenance-funds': 'MaintenanceFund', 'maintenance-rounds': 'MaintenanceRound', providers: 'Provider',
  'service-subscriptions': 'ServiceSubscription', 'utility-bills': 'UtilityBill',
  reconciliations: 'Reconciliation', tickets: 'Ticket',
}
export const legacyEntities = {
  auth: 'Xác thực',
  ...Object.fromEntries(Object.entries(legacyModels).map(([key, model]) => [key, auditEntities[model]])),
}

export const emptyFilters = { requestId: '', entityType: '', action: '', actorId: '', entityId: '', from: '', to: '' }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function auditQuery(filters) {
  const params = {}
  for (const key of Object.keys(emptyFilters)) {
    const value = filters[key]?.trim()
    if (value) params[key] = value
  }
  if (params.actorId && !uuid.test(params.actorId)) return { error: 'Mã người thực hiện phải là UUID hợp lệ.' }
  if (params.entityId && !uuid.test(params.entityId)) return { error: 'Mã đối tượng phải là UUID hợp lệ.' }
  if (params.from && params.to && params.from > params.to) return { error: 'Ngày kết thúc không được trước ngày bắt đầu.' }
  // The date picker includes the last day. The API excludes the upper bound.
  if (params.from) params.from += 'T00:00:00+07:00'
  if (params.to) {
    const end = new Date(params.to + 'T00:00:00+07:00')
    end.setUTCDate(end.getUTCDate() + 1)
    params.to = end.toISOString()
  }
  return { params }
}

const date = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
})
const time = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

export function auditTime(timestamp) {
  const value = new Date(timestamp)
  return { date: date.format(value), time: time.format(value) }
}

export function shortId(value) {
  return value.length > 15 ? value.slice(0, 8) + '…' + value.slice(-4) : value
}

const statusLabels = {
  ACTIVE: 'Đang hoạt động', LOCKED: 'Đã khóa', DISABLED: 'Đã vô hiệu hóa', INACTIVE: 'Ngừng hoạt động',
  VACANT: 'Còn trống', OCCUPIED: 'Đang ở', PENDING: 'Đang chờ', APPROVED: 'Đã duyệt',
  REJECTED: 'Đã từ chối', CANCELLED: 'Đã hủy', DRAFT: 'Bản nháp', ISSUED: 'Đã phát hành',
  CLOSED: 'Đã đóng', PARTIALLY_PAID: 'Đã trả một phần', PAID: 'Đã thanh toán',
  SUCCEEDED: 'Thành công', FAILED: 'Thất bại', EXPIRED: 'Đã hết hạn', POSTED: 'Đã ghi nhận',
  VOIDED: 'Đã đảo giao dịch', CONFIRMED: 'Đã xác nhận', OPEN: 'Mới mở', IN_PROGRESS: 'Đang xử lý',
  RESOLVED: 'Đã giải quyết', RECEIVED: 'Đã tiếp nhận', PROCESSED: 'Đã xử lý',
  DUPLICATE: 'Trùng lặp', REVIEW_REQUIRED: 'Cần kiểm tra',
}

const labels = {
  status: 'Trạng thái', newStatus: 'Trạng thái mới', processingStatus: 'Trạng thái xử lý',
  version: 'Phiên bản', auditReason: 'Lý do', reason: 'Lý do', request: 'Yêu cầu', result: 'Kết quả',
  items: 'Mục', lines: 'Dòng', snapshot: 'Bản ghi', details: 'Chi tiết', allocations: 'Phân bổ',
  roles: 'Vai trò', permissions: 'Quyền', attachments: 'Tệp', roleIds: 'Mã vai trò', permissionIds: 'Mã quyền',
  id: 'Mã bản ghi', userId: 'Mã tài khoản', roleId: 'Mã vai trò', permissionId: 'Mã quyền',
  createdBy: 'Người tạo', updatedBy: 'Người cập nhật', approvedBy: 'Người duyệt', assignedTo: 'Người được giao',
  recordedBy: 'Người ghi nhận', uploadedBy: 'Người tải lên', requestedBy: 'Người yêu cầu',
}

// Project only the fields exposed by the audit API. Never render an arbitrary JSON dump.
function fields(snapshot, result = new Map(), path = '') {
  if (!snapshot || typeof snapshot !== 'object') return result
  for (const [key, value] of Object.entries(snapshot)) {
    let label = Object.hasOwn(labels, key) ? labels[key] : null
    if (Array.isArray(snapshot)) label = String(Number(key) + 1)
    if (!label && /Id$/.test(key) && uuid.test(value)) {
      const model = key[0].toUpperCase() + key.slice(1, -2)
      label = 'Mã ' + (auditEntities[model]?.toLowerCase() || key.slice(0, -2))
    }
    if (!label || value == null) continue
    const name = path ? path + ' › ' + label : label
    if (typeof value === 'object') fields(value, result, name)
    else if (['status', 'newStatus', 'processingStatus'].includes(key) && Object.hasOwn(statusLabels, value)) {
      result.set(name, statusLabels[value] + ' (' + value + ')')
    } else result.set(name, value === '[REDACTED]' ? 'Đã ẩn' : String(value))
  }
  return result
}

export function auditChanges({ beforeData, afterData }) {
  const before = fields(beforeData)
  const after = fields(afterData)
  return [...new Set([...before.keys(), ...after.keys()])].map((name) => ({
    name, before: before.get(name), after: after.get(name),
  }))
}
