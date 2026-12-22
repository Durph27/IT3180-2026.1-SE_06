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
  // Voluntary campaigns. Maintenance funds live in step 3 of "Thu phí".
  voluntaryFunds: '/quy-tu-nguyen',
  // Old address of "Thu hộ"; it redirects to step 4 of "Thu phí".
  utilities: '/thu-ho',
  // Old addresses of the funds pages; they redirect to "Quỹ tự nguyện" or to step 3 of "Thu phí".
  adhocFees: '/quy-va-dong-gop',
  maintenanceFunds: '/quy-bao-tri',
  users: '/quan-ly-tai-khoan',
  auditLogs: '/nhat-ky-kiem-toan',
})

// Step 3 of the newest period (a draft first), with the fund ledger open.
export const MAINTENANCE_PAGE = `${ROUTES.billing}?buoc=3&so-quy=1`
