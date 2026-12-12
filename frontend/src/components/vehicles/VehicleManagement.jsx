import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { getAllVehiclesApi } from '../../api/vehicles'
import { getActiveOccupanciesApi, getAllHouseholdsApi } from '../../api/households'
import { getAllApartmentsApi } from '../../api/apartments'
import { apiErrorMessage } from '../../api/errors'
import { useAuth } from '../../hooks/useAuth'
import { todayInVietnam } from '../../residents/validation'
import { householdPlaceLabel } from '../../utils/billingUtils'
import { formatDateVn } from '../../utils/residentDirectoryUtils'
import {
  filterVehicles,
  summarizeVehicles,
  VEHICLE_STATUS,
  VEHICLE_TYPE_OPTIONS,
  vehicleStatus,
  vehicleTypeLabel,
} from '../../utils/vehicleUtils'
import PageHeader from '../PageHeader'
import StatCard from '../StatCard'
import FilterBar, { FilterField } from '../FilterBar'
import StatusBadge from '../StatusBadge'
import Pagination from '../Pagination'
import ForbiddenView from '../ForbiddenView'
import VehicleFormModal from './VehicleFormModal'
import VehicleParkingModal from './VehicleParkingModal'
import { AlertTriangleIcon, CarIcon, CheckCircleIcon, EditIcon, PlusIcon, RefreshIcon } from '../Icons'

const PAGE_SIZE = 20
const CONTROL = 'form-control block min-h-11 w-full'
const PLATE_TAG = 'rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[13px] font-semibold whitespace-nowrap text-slate-800'
const STATUS_OPTIONS = [
  { value: 'parked', label: 'Đang gửi hoặc sắp gửi' },
  { value: 'ended', label: 'Đã ngừng gửi' },
  { value: 'all', label: 'Tất cả' },
]

/** Ban quản trị: parking registrations of every household (UC-41). */
export default function VehicleManagement({ onBack }) {
  const { isLoading, hasPermission } = useAuth()
  if (isLoading) return null
  // Building-wide read only: a resident's vehicle.read is scoped to a household and shows on "Hộ gia đình".
  if (!hasPermission('vehicle.read')) return <ForbiddenView onBack={onBack} />
  return <VehicleList canWrite={hasPermission('vehicle.write')} />
}

function VehicleList({ canWrite }) {
  const today = todayInVietnam()
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') ?? ''
  const type = searchParams.get('loai') ?? ''
  const status = STATUS_OPTIONS.some((option) => option.value === searchParams.get('trang-thai')) ? searchParams.get('trang-thai') : 'parked'
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState({ revision: -1, vehicles: [], households: [], places: {}, housed: new Set(), error: '' })
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null) // { vehicle? } – null closed, {} new registration
  const [parking, setParking] = useState(null) // { vehicle, mode: 'end' | 'resume' }

  const loading = data.revision !== revision

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    Promise.all([
      getAllVehiclesApi({}, signal),
      getAllHouseholdsApi(signal),
      getActiveOccupanciesApi(today, signal),
      getAllApartmentsApi({ signal }),
    ])
      .then(([vehicles, households, occupancies, apartments]) => {
        if (signal.aborted) return
        const places = {}
        const housed = new Set()
        for (const household of households) {
          const apartment = householdPlaceLabel(household.id, { occupancies, apartments, at: today })
          places[household.id] = apartment ? `${household.code} · Căn ${apartment}` : household.code
          if (apartment) housed.add(household.id)
        }
        setData({ revision, vehicles, households, places, housed, error: '' })
      })
      .catch((err) => {
        if (!signal.aborted) setData({ revision, vehicles: [], households: [], places: {}, housed: new Set(), error: apiErrorMessage(err, 'Không tải được danh sách phương tiện.') })
      })
    return () => controller.abort()
  }, [revision, today])

  const setFilter = (key, value) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next, { replace: true })
    setPage(0)
  }

  const rows = useMemo(
    () => filterVehicles(data.vehicles, { query, type, status }, { today, places: data.places }),
    [data, query, type, status, today],
  )
  const stats = useMemo(() => summarizeVehicles(data.vehicles, today), [data, today])
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages - 1)
  const pageRows = rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
  const filtered = Boolean(query || type || status !== 'parked')
  const columns = canWrite ? 6 : 5

  const done = (message) => {
    setNotice(message)
    setRevision((value) => value + 1)
  }

  return (
    <div className="user-management-container">
      <PageHeader
        title="Phương tiện"
        description="Xe gửi tại chung cư theo từng hộ. Phí gửi xe hằng tháng được tính từ danh sách này vào ngày chốt của đợt thu."
        actions={(
          <>
            <button type="button" className="btn btn-secondary min-h-11" onClick={() => setRevision((value) => value + 1)} disabled={loading}>
              <RefreshIcon size={16} />
              <span>Làm mới</span>
            </button>
            {canWrite && (
              <button type="button" className="btn btn-primary min-h-11" onClick={() => { setNotice(''); setEditing({}) }} disabled={loading || Boolean(data.error)}>
                <PlusIcon size={16} />
                <span>Đăng ký xe</span>
              </button>
            )}
          </>
        )}
      />

      {notice && (
        <div className="alert alert-success" role="status">
          <CheckCircleIcon size={18} className="shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Đang gửi" value={loading ? '…' : stats.parked} icon={CarIcon} />
        <StatCard label="Xe máy" value={loading ? '…' : stats.motorbikes} />
        <StatCard label="Ô tô" value={loading ? '…' : stats.cars} />
        <StatCard label="Xe đạp, xe điện và khác" value={loading ? '…' : stats.others} />
      </div>

      <div role="search" aria-label="Tìm kiếm và lọc phương tiện">
        <FilterBar>
          <FilterField id="vehicle-search" label="Biển số, mã hộ hoặc căn hộ">
            <input
              id="vehicle-search"
              type="search"
              className={CONTROL}
              autoComplete="off"
              spellCheck={false}
              placeholder="VD: 29a12345, B1-0102"
              value={query}
              onChange={(event) => setFilter('q', event.target.value)}
            />
          </FilterField>
          <FilterField id="vehicle-type" label="Loại xe">
            <select id="vehicle-type" className={CONTROL} value={type} onChange={(event) => setFilter('loai', event.target.value)}>
              <option value="">Tất cả loại xe</option>
              {VEHICLE_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </FilterField>
          <FilterField id="vehicle-status" label="Trạng thái">
            <select id="vehicle-status" className={CONTROL} value={status} onChange={(event) => setFilter('trang-thai', event.target.value === 'parked' ? '' : event.target.value)}>
              {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </FilterField>
        </FilterBar>
      </div>

      <div className="table-card">
        <div tabIndex={0} role="region" aria-labelledby="vehicle-table-caption" className="table-wrapper">
          <table className="modern-table">
            <caption id="vehicle-table-caption" className="sr-only">Danh sách phương tiện gửi tại chung cư</caption>
            <thead>
              <tr>
                <th scope="col">Biển số</th>
                <th scope="col">Loại xe</th>
                <th scope="col">Hộ · Căn hộ</th>
                <th scope="col">Thời gian gửi</th>
                <th scope="col">Trạng thái</th>
                {canWrite && <th scope="col" className="text-right!">Thao tác</th>}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={columns} className="empty-table-cell">
                    <div className="table-loading-box">
                      <div className="loading-spinner-ring" />
                      <p>Đang tải danh sách phương tiện…</p>
                    </div>
                  </td>
                </tr>
              ) : data.error ? (
                <tr>
                  <td colSpan={columns} className="empty-table-cell">
                    <div className="empty-state-box" role="alert">
                      <AlertTriangleIcon size={32} className="text-red-600" />
                      <p>{data.error}</p>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRevision((value) => value + 1)}>Thử lại</button>
                    </div>
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={columns} className="empty-table-cell">
                    <div className="empty-state-box">
                      <CarIcon size={32} className="text-slate-400" />
                      {filtered ? (
                        <>
                          <p className="font-semibold text-slate-900">Không có xe khớp bộ lọc</p>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setSearchParams({}, { replace: true }); setPage(0) }}>Xóa bộ lọc</button>
                        </>
                      ) : (
                        <>
                          <p className="font-semibold text-slate-900">Chưa có xe nào đang gửi</p>
                          <p>{canWrite ? 'Bấm "Đăng ký xe" để thêm xe đầu tiên của một hộ.' : 'Ban quản trị chưa đăng ký xe nào.'}</p>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ) : pageRows.map((vehicle) => {
                const state = vehicleStatus(vehicle, today)
                const meta = VEHICLE_STATUS[state]
                return (
                  <tr key={vehicle.id}>
                    <th scope="row" className="row-header-th"><span className={PLATE_TAG}>{vehicle.plateNo}</span></th>
                    <td data-label="Loại xe">{vehicleTypeLabel(vehicle.vehicleType)}</td>
                    <td data-label="Hộ · Căn hộ">{data.places[vehicle.householdId] ?? '—'}</td>
                    <td data-label="Thời gian gửi" className="whitespace-nowrap">
                      Từ {formatDateVn(vehicle.registeredFrom)}
                      {vehicle.registeredTo && <span className="block text-xs text-slate-500">đến {formatDateVn(vehicle.registeredTo)}</span>}
                    </td>
                    <td data-label="Trạng thái">
                      <StatusBadge tone={meta.tone}>{state === 'ENDING' ? `Ngừng từ ${formatDateVn(vehicle.registeredTo)}` : meta.label}</StatusBadge>
                    </td>
                    {canWrite && (
                      <td data-label="Thao tác" className="text-right!">
                        <div className="inline-flex flex-wrap justify-end gap-2">
                          {state !== 'ENDED' && (
                            <button type="button" className="btn btn-secondary btn-sm min-h-11" onClick={() => { setNotice(''); setEditing({ vehicle }) }} aria-label={`Sửa xe ${vehicle.plateNo}`}>
                              <EditIcon size={14} />
                              <span>Sửa</span>
                            </button>
                          )}
                          {state === 'ENDED' ? (
                            <button type="button" className="btn btn-secondary btn-sm min-h-11" onClick={() => { setNotice(''); setParking({ vehicle, mode: 'resume' }) }} aria-label={`Cho xe ${vehicle.plateNo} gửi lại`}>
                              Gửi lại
                            </button>
                          ) : (
                            <button type="button" className="btn btn-outline btn-sm min-h-11" onClick={() => { setNotice(''); setParking({ vehicle, mode: 'end' }) }} aria-label={`Ngừng gửi xe ${vehicle.plateNo}`}>
                              Ngừng gửi
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Pagination page={currentPage} totalPages={totalPages} totalElements={rows.length} unit="xe" disabled={loading} onPageChange={setPage} />
      </div>

      {editing && (
        <VehicleFormModal
          vehicle={editing.vehicle ?? null}
          vehicles={data.vehicles}
          households={data.households}
          places={data.places}
          housed={data.housed}
          onClose={() => setEditing(null)}
          onSaved={done}
        />
      )}
      {parking && (
        <VehicleParkingModal
          vehicle={parking.vehicle}
          mode={parking.mode}
          place={data.places[parking.vehicle.householdId] ?? ''}
          onClose={() => setParking(null)}
          onSaved={done}
        />
      )}
    </div>
  )
}
