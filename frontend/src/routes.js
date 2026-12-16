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
  fixedFees: '/phi-dinh-ky',
  adhocFees: '/phi-phat-sinh',
  utilities: '/thu-ho',
  // Old address of the maintenance page; redirects to the maintenance tab of adhocFees.
  maintenanceFunds: '/quy-bao-tri',
  users: '/quan-ly-tai-khoan',
  auditLogs: '/nhat-ky-kiem-toan',
})

export const MAINTENANCE_PAGE = `${ROUTES.adhocFees}?tab=bao-tri`
export const VOLUNTARY_PAGE = `${ROUTES.adhocFees}?tab=tu-nguyen`
