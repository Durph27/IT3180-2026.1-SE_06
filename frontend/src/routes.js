export const ROUTES = Object.freeze({
  login: '/dang-nhap',
  register: '/dang-ky',
  overview: '/tong-quan',
  apartments: '/can-ho',
  fees: '/bieu-phi',
  residents: '/nhan-khau',
  billing: '/khoan-thu',
  payments: '/thanh-toan',
  reports: '/bao-cao',
  family: '/ho-gia-dinh',
  residenceChanges: '/tam-tru-tam-vang',
  vehicles: '/phuong-tien',
  tickets: '/phan-anh',
  notices: '/thong-bao',
  sentNotices: '/thong-bao/da-gui',
  // The price list is step 2 of "Thu phí" now; this address redirects there.
  fixedFees: '/phi-dinh-ky',
  // Maintenance funds and voluntary campaigns: collected per round, not every month.
  adhocFees: '/quy-va-dong-gop',
  utilities: '/thu-ho',
  // Old addresses of the maintenance page; both redirect to the maintenance tab of adhocFees.
  maintenanceFunds: '/quy-bao-tri',
  users: '/quan-ly-tai-khoan',
  auditLogs: '/nhat-ky-kiem-toan',
})

export const MAINTENANCE_PAGE = `${ROUTES.adhocFees}?tab=bao-tri`
export const VOLUNTARY_PAGE = `${ROUTES.adhocFees}?tab=tu-nguyen`
