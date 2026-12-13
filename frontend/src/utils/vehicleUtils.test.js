import test from 'node:test'
import assert from 'node:assert/strict'
import {
  displayPlate,
  filterVehicles,
  findPlateClash,
  plateKey,
  summarizeVehicles,
  unpricedVehicleTypes,
  validateEndDate,
  validateVehicleForm,
  vehicleStatus,
} from './vehicleUtils.js'

const TODAY = '2026-12-12'
const vehicle = (overrides = {}) => ({
  id: 'v1', householdId: 'hh-1', plateNo: '29A-123.45', vehicleType: 'MOTORBIKE', registeredFrom: '2026-01-01', registeredTo: null, ...overrides,
})

test('plates display upper case and compare on letters and digits only, like the server', () => {
  assert.equal(displayPlate('  29a-123.45 '), '29A-123.45')
  assert.equal(displayPlate('30h   678.90'), '30H 678.90')
  assert.equal(plateKey('29a-123.45'), '29A12345')
  assert.equal(plateKey('29A 123 45'), plateKey('29a.123-45'))
  assert.equal(plateKey('-.-'), '')
})

test('vehicle status follows the snapshot rule: parked from the first day, not on the end day', () => {
  assert.equal(vehicleStatus(vehicle(), TODAY), 'ACTIVE')
  assert.equal(vehicleStatus(vehicle({ registeredTo: '2026-12-20' }), TODAY), 'ENDING')
  assert.equal(vehicleStatus(vehicle({ registeredTo: TODAY }), TODAY), 'ENDED')
  assert.equal(vehicleStatus(vehicle({ registeredFrom: TODAY }), TODAY), 'ACTIVE')
  assert.equal(vehicleStatus(vehicle({ registeredFrom: '2026-12-13' }), TODAY), 'UPCOMING')
})

test('a plate clashes only with an overlapping registration of another vehicle', () => {
  const others = [vehicle({ id: 'old', registeredTo: '2026-06-01' })]
  assert.equal(findPlateClash({ plateNo: '29a12345', registeredFrom: '2026-06-01', registeredTo: null }, others), null)
  assert.equal(findPlateClash({ plateNo: '29a12345', registeredFrom: '2026-05-31', registeredTo: null }, others)?.id, 'old')
  assert.equal(findPlateClash({ plateNo: '29a12345', registeredFrom: '2026-05-31', registeredTo: null }, others, 'old'), null)
})

test('new registration form builds the full request and explains every problem in Vietnamese', () => {
  const empty = validateVehicleForm({ householdId: '', plateNo: ' ', vehicleType: '', registeredFrom: '', registeredTo: '' })
  assert.deepEqual(Object.keys(empty.errors).sort(), ['householdId', 'plateNo', 'registeredFrom', 'vehicleType'])
  assert.equal(empty.payload, null)

  assert.match(validateVehicleForm({ householdId: 'hh-1', plateNo: '29A/123', vehicleType: 'CAR', registeredFrom: TODAY }).errors.plateNo, /chỉ gồm/)
  assert.match(validateVehicleForm({ householdId: 'hh-1', plateNo: '29A-1', vehicleType: 'CAR', registeredFrom: TODAY, registeredTo: TODAY }).errors.registeredTo, /phải sau/)
  assert.match(validateVehicleForm({ householdId: 'hh-2', plateNo: '29a 12345', vehicleType: 'CAR', registeredFrom: TODAY }, { vehicles: [vehicle()] }).errors.plateNo, /29A-123\.45 đang được đăng ký/)

  const ok = validateVehicleForm({ householdId: 'hh-1', plateNo: ' 30h-678.90 ', vehicleType: 'CAR', registeredFrom: TODAY, registeredTo: '' })
  assert.deepEqual(ok.errors, {})
  assert.deepEqual(ok.payload, { householdId: 'hh-1', plateNo: '30H-678.90', vehicleType: 'CAR', registeredFrom: TODAY, registeredTo: null })
})

test('edit form sends only what changed and keeps its own plate', () => {
  const editing = vehicle()
  const same = validateVehicleForm({ ...editing, plateNo: '29a-123.45' }, { vehicles: [editing], editing })
  assert.deepEqual(same.payload, {})
  const changed = validateVehicleForm({ ...editing, plateNo: '29A-999.99', vehicleType: 'CAR' }, { vehicles: [editing], editing })
  assert.deepEqual(changed.payload, { plateNo: '29A-999.99', vehicleType: 'CAR' })
})

test('stop-parking date must come after the first parked day', () => {
  assert.match(validateEndDate(vehicle(), ''), /Chọn ngày/)
  assert.match(validateEndDate(vehicle(), '2026-01-01'), /phải sau/)
  assert.equal(validateEndDate(vehicle(), '2026-01-02'), '')
})

test('list filters default to parked vehicles and search plates however they are typed', () => {
  const rows = [
    vehicle(),
    vehicle({ id: 'v2', plateNo: '30H-678.90', vehicleType: 'CAR', householdId: 'hh-2' }),
    vehicle({ id: 'v3', plateNo: '29E-111.22', registeredTo: '2026-06-01' }),
    vehicle({ id: 'v4', plateNo: 'THE-XD-01', vehicleType: 'BICYCLE', registeredFrom: '2027-01-01' }),
  ]
  const ids = (list) => list.map((row) => row.id)
  const ctx = { today: TODAY, places: { 'hh-2': 'HK-B1-0104 · Căn B1-0104' } }
  assert.deepEqual(ids(filterVehicles(rows, {}, ctx)), ['v1', 'v2', 'v4'])
  assert.deepEqual(ids(filterVehicles(rows, { status: 'ended' }, ctx)), ['v3'])
  assert.deepEqual(ids(filterVehicles(rows, { status: 'all', query: '29a12345' }, ctx)), ['v1'])
  assert.deepEqual(ids(filterVehicles(rows, { query: 'b1-0104' }, ctx)), ['v2'])
  assert.deepEqual(ids(filterVehicles(rows, { type: 'BICYCLE' }, ctx)), ['v4'])
  assert.deepEqual(summarizeVehicles(rows, TODAY), { parked: 2, motorbikes: 1, cars: 1, others: 0 })
})

test('vehicle types without a price today are reported so the board knows they are not billed', () => {
  const rates = [
    { vehicleType: 'MOTORBIKE', effectiveFrom: '2026-01-01', effectiveTo: null },
    { vehicleType: 'CAR', effectiveFrom: '2026-01-01', effectiveTo: '2026-12-01' },
    { vehicleType: 'BICYCLE', effectiveFrom: '2027-01-01', effectiveTo: null },
  ]
  assert.deepEqual(unpricedVehicleTypes(rates, TODAY).map((option) => option.value), ['CAR', 'BICYCLE', 'OTHER'])
})
