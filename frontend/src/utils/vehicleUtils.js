import { VEHICLE_TYPE_OPTIONS } from './feeValidation.js'

export { VEHICLE_TYPE_OPTIONS }

export const PLATE_MAX_LENGTH = 20
// Letters, digits, spaces, dots and dashes: "29A-123.45", "30H 678.90" or a bicycle card "THE-XD-0001".
export const PLATE_PATTERN = '[A-Za-z0-9][A-Za-z0-9 .\\-]*'

export function vehicleTypeLabel(type) {
  return VEHICLE_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? type ?? '—'
}

/** Same display form the server stores: trimmed, single spaces, upper case. */
export function displayPlate(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toUpperCase()
}

/** Same comparison key as the server: letters and digits only, so "29a12345" equals "29A-123.45". */
export function plateKey(value) {
  return String(value ?? '').replace(/[^\p{L}\p{N}]/gu, '').toUpperCase()
}

export const VEHICLE_STATUS = Object.freeze({
  ACTIVE: { label: 'Đang gửi', tone: 'success' },
  ENDING: { label: 'Sắp ngừng gửi', tone: 'warning' },
  UPCOMING: { label: 'Chưa bắt đầu', tone: 'info' },
  ENDED: { label: 'Đã ngừng gửi', tone: 'neutral' },
})

/** Parking state on a date; billing uses the same rule at each month's snapshot date. */
export function vehicleStatus(vehicle, today) {
  if (vehicle.registeredTo && vehicle.registeredTo <= today) return 'ENDED'
  if (vehicle.registeredFrom > today) return 'UPCOMING'
  return vehicle.registeredTo ? 'ENDING' : 'ACTIVE'
}

export function isParked(vehicle, today) {
  return ['ACTIVE', 'ENDING'].includes(vehicleStatus(vehicle, today))
}

function overlaps(a, b) {
  return (!b.registeredTo || a.registeredFrom < b.registeredTo) && (!a.registeredTo || b.registeredFrom < a.registeredTo)
}

/** The registration that already uses this plate in an overlapping period, if any. */
export function findPlateClash(candidate, vehicles = [], ignoreId = null) {
  const key = plateKey(candidate.plateNo)
  if (!key) return null
  return vehicles.find((other) => other.id !== ignoreId && plateKey(other.plateNo) === key && overlaps(candidate, other)) ?? null
}

/**
 * Checks the register / edit form. On success returns the request body: the full vehicle for a new
 * registration, only the changed fields for an edit.
 */
export function validateVehicleForm(form, { vehicles = [], editing = null } = {}) {
  const errors = {}
  const plateNo = displayPlate(form.plateNo)
  if (!editing && !form.householdId) errors.householdId = 'Chọn hộ gửi xe.'
  if (!plateNo) errors.plateNo = 'Nhập biển số hoặc mã thẻ gửi xe.'
  else if (plateNo.length > PLATE_MAX_LENGTH) errors.plateNo = `Biển số tối đa ${PLATE_MAX_LENGTH} ký tự.`
  else if (!new RegExp(`^(?:${PLATE_PATTERN})$`).test(plateNo)) errors.plateNo = 'Biển số chỉ gồm chữ, số, dấu cách, dấu chấm và dấu gạch ngang.'
  if (!VEHICLE_TYPE_OPTIONS.some((option) => option.value === form.vehicleType)) errors.vehicleType = 'Chọn loại xe.'
  const registeredFrom = editing ? editing.registeredFrom : form.registeredFrom
  const registeredTo = form.registeredTo || null
  if (!registeredFrom) errors.registeredFrom = 'Chọn ngày bắt đầu gửi.'
  if (registeredTo && registeredFrom && registeredTo <= registeredFrom) errors.registeredTo = 'Ngày ngừng gửi phải sau ngày bắt đầu gửi.'
  if (!errors.plateNo && registeredFrom && !errors.registeredTo) {
    const clash = findPlateClash({ plateNo, registeredFrom, registeredTo }, vehicles, editing?.id)
    if (clash) errors.plateNo = `Biển số ${clash.plateNo} đang được đăng ký gửi trong khoảng thời gian này.`
  }
  if (Object.keys(errors).length) return { errors, payload: null }
  if (!editing) {
    return { errors, payload: { householdId: form.householdId, plateNo, vehicleType: form.vehicleType, registeredFrom, registeredTo } }
  }
  const payload = {}
  if (plateNo !== editing.plateNo) payload.plateNo = plateNo
  if (form.vehicleType !== editing.vehicleType) payload.vehicleType = form.vehicleType
  if (registeredTo !== (editing.registeredTo ?? null)) payload.registeredTo = registeredTo
  return { errors, payload }
}

/** Checks the "stop parking" date of one vehicle. */
export function validateEndDate(vehicle, registeredTo) {
  if (!registeredTo) return 'Chọn ngày ngừng gửi.'
  if (registeredTo <= vehicle.registeredFrom) return 'Ngày ngừng gửi phải sau ngày bắt đầu gửi.'
  return ''
}

const STATUS_FILTERS = Object.freeze({
  parked: (status) => status === 'ACTIVE' || status === 'ENDING' || status === 'UPCOMING',
  ended: (status) => status === 'ENDED',
  all: () => true,
})

/** Filters the board's list; `places` maps householdId to "HK001 · B1-0101" for the search box. */
export function filterVehicles(rows, { query = '', type = '', status = 'parked', householdId = '' } = {}, { today, places = {} } = {}) {
  const term = plateKey(query)
  const text = String(query).trim().toLocaleLowerCase('vi')
  const keep = STATUS_FILTERS[status] ?? STATUS_FILTERS.all
  return rows.filter((vehicle) => {
    if (type && vehicle.vehicleType !== type) return false
    if (householdId && vehicle.householdId !== householdId) return false
    if (!keep(vehicleStatus(vehicle, today))) return false
    if (!text) return true
    return (term && plateKey(vehicle.plateNo).includes(term))
      || String(places[vehicle.householdId] ?? '').toLocaleLowerCase('vi').includes(text)
  })
}

/** Counts of vehicles parked today, by type, for the stat cards. */
export function summarizeVehicles(rows, today) {
  const parked = rows.filter((vehicle) => isParked(vehicle, today))
  const count = (type) => parked.filter((vehicle) => vehicle.vehicleType === type).length
  return { parked: parked.length, motorbikes: count('MOTORBIKE'), cars: count('CAR'), others: count('BICYCLE') + count('OTHER') }
}

/** Vehicle types a per-vehicle fee has no price for today; such vehicles are left off the monthly bill. */
export function unpricedVehicleTypes(rates = [], today) {
  const priced = new Set(rates
    .filter((rate) => rate.effectiveFrom <= today && (!rate.effectiveTo || rate.effectiveTo > today))
    .map((rate) => rate.vehicleType))
  return VEHICLE_TYPE_OPTIONS.filter((option) => !priced.has(option.value))
}
