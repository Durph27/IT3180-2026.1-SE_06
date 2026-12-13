import { useEffect, useState } from 'react'
import { getApartmentByIdApi, getBuildingByIdApi } from '../api/apartments'
import { getActiveOccupanciesApi, getHouseholdApi } from '../api/households'
import { apiErrorMessage } from '../api/errors'
import { todayInVietnam } from '../residents/validation'
import { formatDateVn } from '../utils/residentDirectoryUtils'
import { ApartmentIcon } from './Icons'

function formatArea(value) {
  const number = Number(value)
  return Number.isFinite(number) ? `${number.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²` : '—'
}

/** US04: the apartment(s) a resident's household currently occupies, read from the scoped residence API. */
export default function HouseholdApartmentCard({ householdId }) {
  const [state, setState] = useState({ loading: true, error: '', household: null, places: [] })

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const at = todayInVietnam()
    Promise.all([getHouseholdApi(householdId, signal), getActiveOccupanciesApi(at, signal)])
      .then(async ([household, occupancies]) => {
        const own = occupancies.filter((row) => row.householdId === householdId)
        const places = await Promise.all(own.map(async (occupancy) => {
          const apartment = await getApartmentByIdApi(occupancy.apartmentId, { signal })
          const building = await getBuildingByIdApi(apartment.buildingId, { signal }).catch(() => null)
          return { occupancy, apartment, building }
        }))
        if (!signal.aborted) setState({ loading: false, error: '', household, places })
      })
      .catch((cause) => {
        if (!signal.aborted) setState({ loading: false, error: apiErrorMessage(cause, 'Không tải được thông tin căn hộ.'), household: null, places: [] })
      })
    return () => controller.abort()
  }, [householdId])

  const { loading, error, household, places } = state
  return (
    <section className="table-card" aria-labelledby="apartment-info-title">
      <h2 id="apartment-info-title" className="section-title flex items-center gap-2">
        <ApartmentIcon size={18} className="text-(--primary)" />Thông tin căn hộ
      </h2>
      <div className="px-6 pb-5">
        {loading && <p role="status" className="m-0 text-slate-500">Đang tải thông tin căn hộ…</p>}
        {error && <p className="alert alert-error mb-0!" role="alert">{error}</p>}
        {!loading && !error && places.length === 0 && (
          <p className="m-0 text-slate-500">Hộ {household?.code} hiện chưa được ghi nhận cư trú tại căn hộ nào.</p>
        )}
        {places.map(({ occupancy, apartment, building }) => (
          <dl key={occupancy.id} className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
            {[
              ['Mã căn hộ', apartment.code],
              ['Tòa nhà', building?.name || building?.code || '—'],
              ['Tầng', apartment.floorNo ?? '—'],
              ['Diện tích', formatArea(apartment.areaM2)],
              ['Mã hộ', household?.code || '—'],
              ['Cư trú từ', formatDateVn(occupancy.validFrom)],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs font-semibold text-slate-500 uppercase">{label}</dt>
                <dd className="m-0 mt-0.5 font-semibold text-slate-900 wrap-anywhere">{value}</dd>
              </div>
            ))}
          </dl>
        ))}
      </div>
    </section>
  )
}
