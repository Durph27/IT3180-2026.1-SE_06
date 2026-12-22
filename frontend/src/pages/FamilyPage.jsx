import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { placeOptionLabel, useHouseholdPlaces } from '../hooks/useHouseholdPlaces'
import { addFamilyMemberApi } from '../api/households'
import { getCurrentHouseholdMembersApi, getResidentApi } from '../api/residents'
import ResidentTimelineModal from '../components/ResidentTimelineModal'
import { apiErrorMessage } from '../api/errors'
import { useAuth } from '../hooks/useAuth'
import ForbiddenView from '../components/ForbiddenView'
import PageHeader from '../components/PageHeader'
import HouseholdVehicles from '../components/vehicles/HouseholdVehicles'
import HouseholdApartmentCard from '../components/HouseholdApartmentCard'
import StatusBadge from '../components/StatusBadge'
import { formatDateVn } from '../utils/residentDirectoryUtils'
import { FAMILY_RELATIONSHIPS, familyMemberError, GENDERS } from '../components/personOptions'
import { todayInVietnam } from '../residents/validation'
import { ROUTES } from '../routes'

const EMPTY = { fullName: '', birthDate: '', gender: 'UNSPECIFIED', relationship: 'CON', identityNo: '', phone: '' }

export default function FamilyPage({ onBack }) {
  const { householdIds, hasRole, hasPermission } = useAuth()
  const [selected, setSelected] = useState('')
  const available = householdIds.filter((householdId) => hasPermission('household.read', { householdId }))
  const places = useHouseholdPlaces(available, hasRole('RESIDENT'))
  const householdId = available.includes(selected) ? selected : available[0]
  if (!hasRole('RESIDENT') || !householdId) return <ForbiddenView onBack={onBack} />
  return (
    <FamilyContent key={householdId} householdId={householdId} place={places[householdId] || ''}>
      {available.length > 1 && (
        <select className="form-control w-auto!" aria-label="Chọn hộ gia đình" value={householdId} onChange={(event) => setSelected(event.target.value)}>
          {available.map((id, index) => <option key={id} value={id}>{placeOptionLabel(places, id, index, available.length)}</option>)}
        </select>
      )}
    </FamilyContent>
  )
}

function FamilyContent({ householdId, place, children }) {
  const { user, hasPermission } = useAuth()
  const [members, setMembers] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [version, setVersion] = useState(0)

  const [timeline, setTimeline] = useState(null)
  const canReadIdentity = hasPermission('resident.identity.read', { householdId })
  const canReadResidents = hasPermission('resident.read', { householdId })

  useEffect(() => {
    if (!canReadResidents) return
    const controller = new AbortController()
    const { signal } = controller
    getCurrentHouseholdMembersApi(householdId, signal)
      .then((rows) => Promise.all(rows.map(async (row) => ({
        ...row, resident: await getResidentApi(row.residentId, signal),
      }))))
      .then((rows) => {
        if (signal.aborted) return
        setMembers(rows)
        setError('')
      })
      .catch((err) => {
        if (!signal.aborted) setError(apiErrorMessage(err, 'Không thể tải danh sách nhân khẩu.'))
      })
    return () => controller.abort()
  }, [householdId, version, canReadResidents])

  const isHead = !!members?.some((member) => member.isHead && member.residentId === user.residentId)
  const canAdd = isHead && hasPermission('household.family.write', { householdId })
  const canReport = hasPermission('ticket.write', { householdId })
  const canSeeTickets = hasPermission('ticket.read', { householdId })

  return (
    <div className="user-management-container">
      <PageHeader
        title={place ? `Hộ gia đình của tôi · Căn ${place}` : 'Hộ gia đình của tôi'}
        actions={
          <>
            {children}
            <Link to={ROUTES.residenceChanges} className="btn btn-outline min-h-11 flex! items-center">
              Tạm trú, tạm vắng
            </Link>
            {canSeeTickets && (
              <Link to={ROUTES.tickets} className="btn btn-outline min-h-11 flex! items-center">
                Phản ánh
              </Link>
            )}
          </>
        }
      />
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      {error && <p className="alert alert-error" role="alert">{error}</p>}
      <HouseholdApartmentCard householdId={householdId} />
      {canReadResidents && (
        <div className="grid min-w-0 grid-cols-1 items-start gap-6">
          <section className="table-card" aria-labelledby="family-title">
            <h2 id="family-title" className="section-title">
              Nhân khẩu đang cư trú{members?.length ? ` (${members.length})` : ''}
            </h2>
            {error ? <button type="button" className="btn btn-outline mx-6 mb-5" onClick={() => { setError(''); setVersion((value) => value + 1) }}>Thử lại</button>
              : members?.length === 0 ? <p className="px-6 pb-5">Chưa có nhân khẩu đang cư trú.</p>
              : members === null ? <p role="status" className="px-6 pb-5">Đang tải danh sách nhân khẩu…</p> : (
              <div className="table-wrapper" tabIndex={0} role="region" aria-label="Bảng nhân khẩu đang cư trú">
                <table className="modern-table family-table">
                  <caption className="sr-only">Nhân khẩu đang cư trú trong hộ</caption>
                  <thead>
                    <tr>
                      <th scope="col">Họ tên</th>
                      <th scope="col">Ngày sinh</th>
                      <th scope="col">CCCD</th>
                      <th scope="col">Quan hệ</th>
                      <th scope="col">Cư trú</th>
                      <th scope="col">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((member) => (
                      <tr key={member.id}>
                        <td data-label="Họ tên" className="font-semibold text-slate-900">{member.resident.fullName}</td>
                        <td data-label="Ngày sinh" className="whitespace-nowrap">{formatDateVn(member.resident.birthDate)}</td>
                        <td data-label="CCCD" className="font-mono">{canReadIdentity ? member.resident.identityNo || 'Chưa cập nhật' : '••••••••••••'}</td>
                        <td data-label="Quan hệ">{member.isHead ? <span className="resident-head">Chủ hộ</span> : member.relationship || '—'}</td>
                        <td data-label="Cư trú">
                          <div>
                            {member.validTo
                              ? <StatusBadge tone="info">Tạm trú đến {formatDateVn(member.validTo)}</StatusBadge>
                              : <StatusBadge tone="success">Thường trú</StatusBadge>}
                            <span className="mt-1 block text-xs text-slate-600">Từ {formatDateVn(member.validFrom)}</span>
                          </div>
                        </td>
                        <td data-label="Thao tác">
                          <button type="button" className="btn btn-outline btn-sm whitespace-nowrap"
                            onClick={() => setTimeline({ ...member, ...member.resident, id: member.residentId, apartmentCode: place })}>
                            Lịch sử cư trú
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canReport && members !== null && (
              <p className="m-0 border-0 border-t border-solid border-slate-200 px-6 py-4 text-sm text-slate-600">
                Thấy thông tin sai? Bấm <strong>Báo sai sót</strong> ở cuối thanh điều hướng, ghi rõ nhân khẩu và thông tin đúng để Ban quản trị kiểm tra và sửa.
              </p>
            )}
          </section>
          {canAdd && <AddMemberForm householdId={householdId} onAdded={(name) => { setNotice(`Đã thêm nhân khẩu "${name}".`); setVersion((value) => value + 1) }} />}
          {members !== null && !isHead && !error && <p className="alert alert-info">Chỉ chủ hộ mới được thêm nhân khẩu.</p>}
          {timeline && (
            <ResidentTimelineModal isOpen resident={timeline} householdId={householdId} householdLabel={place} onClose={() => setTimeline(null)} />
          )}
        </div>
      )}
      {hasPermission('vehicle.read', { householdId }) && <HouseholdVehicles householdId={householdId} />}
    </div>
  )
}

function AddMemberForm({ householdId, onAdded }) {
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const update = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }))

  const submit = async (event) => {
    event.preventDefault()
    const problem = familyMemberError(form)
    setError(problem)
    if (problem) return
    setSaving(true)
    try {
      await addFamilyMemberApi(householdId, {
        fullName: form.fullName.trim(), birthDate: form.birthDate, gender: form.gender,
        relationship: form.relationship, identityNo: form.identityNo || null, phone: form.phone || null,
      })
      onAdded(form.fullName.trim())
      setForm(EMPTY)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không thể thêm nhân khẩu.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="table-card" aria-labelledby="family-add-title">
      <h2 id="family-add-title" className="section-title">Thêm người trong gia đình</h2>
      <p className="px-6 pb-4 text-sm text-slate-600">Thêm nhân khẩu vào hộ sẽ không tạo tài khoản đăng nhập.</p>
      {error && <p className="alert alert-error" role="alert">{error}</p>}
      <form onSubmit={submit} className="modern-form family-form" aria-busy={saving}>
        <div className="form-grid-2">
          <div className="form-group">
            <label htmlFor="family-name">Họ và tên</label>
            <input id="family-name" name="fullName" className="form-control" maxLength={120} value={form.fullName} onChange={update} disabled={saving} required />
          </div>
          <div className="form-group">
            <label htmlFor="family-relationship">Quan hệ với chủ hộ</label>
            <select id="family-relationship" name="relationship" className="form-control" value={form.relationship} onChange={update} disabled={saving}>
              {FAMILY_RELATIONSHIPS.map((value) => <option key={value}>{value}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="family-birth">Ngày sinh</label>
            <input id="family-birth" name="birthDate" type="date" className="form-control" max={todayInVietnam()} value={form.birthDate} onChange={update} disabled={saving} required />
          </div>
          <div className="form-group">
            <label htmlFor="family-gender">Giới tính</label>
            <select id="family-gender" name="gender" className="form-control" value={form.gender} onChange={update} disabled={saving}>
              {GENDERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="family-identity">Số CCCD (nếu có)</label>
            <input id="family-identity" name="identityNo" className="form-control" inputMode="numeric" pattern="[0-9]{12}" title="CCCD gồm đúng 12 chữ số" maxLength={12} value={form.identityNo} onChange={update} disabled={saving} />
          </div>
          <div className="form-group">
            <label htmlFor="family-phone">Số điện thoại (nếu có)</label>
            <input id="family-phone" name="phone" type="tel" className="form-control" inputMode="numeric" pattern="[0-9]{10}" title="Số điện thoại gồm đúng 10 chữ số" maxLength={10} value={form.phone} onChange={update} disabled={saving} />
          </div>
        </div>
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang lưu…' : 'Thêm nhân khẩu'}</button>
      </form>
    </section>
  )
}
