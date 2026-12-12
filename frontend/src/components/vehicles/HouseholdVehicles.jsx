import { useEffect, useState } from 'react'
import { getAllVehiclesApi } from '../../api/vehicles'
import { apiErrorMessage } from '../../api/errors'
import { todayInVietnam } from '../../residents/validation'
import { formatDateVn } from '../../utils/residentDirectoryUtils'
import { VEHICLE_STATUS, vehicleStatus, vehicleTypeLabel } from '../../utils/vehicleUtils'
import StatusBadge from '../StatusBadge'

/** A household's own vehicles, read only (UC-42): registering or stopping goes through Ban quản trị. */
export default function HouseholdVehicles({ householdId }) {
  const today = todayInVietnam()
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState({ key: '', vehicles: [], error: '' })
  const key = `${householdId}|${revision}`

  useEffect(() => {
    const controller = new AbortController()
    getAllVehiclesApi({ householdId }, controller.signal)
      .then((vehicles) => { if (!controller.signal.aborted) setResult({ key, vehicles, error: '' }) })
      .catch((err) => { if (!controller.signal.aborted) setResult({ key, vehicles: [], error: apiErrorMessage(err, 'Không tải được phương tiện của hộ.') }) })
    return () => controller.abort()
  }, [householdId, key])

  const loading = result.key !== key
  // Stopped vehicles stay out of the way; the household cares about what is parked now or soon.
  const vehicles = result.vehicles.filter((vehicle) => vehicleStatus(vehicle, today) !== 'ENDED')

  return (
    <section className="table-card" aria-labelledby="household-vehicles-title">
      <h2 id="household-vehicles-title" className="section-title">Phương tiện của hộ</h2>
      <div className="px-6 pb-5">
        {loading ? <p className="m-0" role="status">Đang tải phương tiện…</p> : result.error ? (
          <div className="alert alert-error items-center!" role="alert">
            <span className="flex-1">{result.error}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRevision((value) => value + 1)}>Thử lại</button>
          </div>
        ) : vehicles.length === 0 ? (
          <p className="m-0 text-slate-600">Hộ chưa đăng ký phương tiện nào.</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {vehicles.map((vehicle) => {
              const state = vehicleStatus(vehicle, today)
              return (
                <li key={vehicle.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-0 border-t border-solid border-slate-200 py-2.5">
                  <span className="min-w-0">
                    <span className="font-mono font-semibold text-slate-900">{vehicle.plateNo}</span>
                    <span className="ml-2 text-slate-600">{vehicleTypeLabel(vehicle.vehicleType)}</span>
                    <span className="block text-xs text-slate-500">
                      Gửi từ {formatDateVn(vehicle.registeredFrom)}{vehicle.registeredTo ? ` đến ${formatDateVn(vehicle.registeredTo)}` : ''}
                    </span>
                  </span>
                  <StatusBadge tone={VEHICLE_STATUS[state].tone}>{VEHICLE_STATUS[state].label}</StatusBadge>
                </li>
              )
            })}
          </ul>
        )}
        <p className="mt-3 mb-0 text-xs text-slate-500">Muốn đăng ký thêm hoặc ngừng gửi xe, vui lòng liên hệ Ban quản trị.</p>
      </div>
    </section>
  )
}
