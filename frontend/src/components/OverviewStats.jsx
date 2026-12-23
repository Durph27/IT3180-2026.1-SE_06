const tones = {
  default: 'bg-blue-50 text-blue-700',
  success: 'bg-emerald-50 text-emerald-700',
  warning: 'bg-amber-50 text-amber-800',
}

export function OverviewMetric({ icon: Icon, label, value, tone = 'default', unavailable }) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-2 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center gap-2 text-[13px] leading-snug font-semibold text-slate-600">
        <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${tones[unavailable ? 'default' : tone]}`} aria-hidden="true">
          <Icon size={18} />
        </span>
        {label}
      </div>
      {value === '…' ? (
        <div className="h-8 w-2/3 rounded-md bg-slate-100 motion-safe:animate-pulse" aria-label="Đang tải" role="status" />
      ) : (
        <strong className="overview-value" data-long={String(value).length > 14 || undefined}>{unavailable ? '—' : value}</strong>
      )}
    </div>
  )
}

export function RatioRing({ percent, label }) {
  return (
    <div className="relative grid size-32 shrink-0 place-items-center">
      <svg viewBox="0 0 100 100" className="absolute inset-0" fill="none" strokeWidth="9" aria-hidden="true">
        <circle cx="50" cy="50" r="44" stroke="#e6eefc" />
        {percent > 0 && <circle cx="50" cy="50" r="44" stroke={percent === 100 ? '#047857' : '#2563eb'}
          pathLength="100" strokeDasharray={`${percent} 100`} transform="rotate(-90 50 50)" />}
      </svg>
      <div className="text-center">
        <strong className="block text-2xl font-extrabold tracking-tight tabular-nums">{percent}%</strong>
        <span className="text-xs font-medium text-slate-600">{label}</span>
      </div>
    </div>
  )
}

export function AccountOverview({ stats, loading }) {
  const { totalUsers, activeUsers, lockedUsers } = stats
  return (
    <section className="rounded-2xl border border-solid border-slate-200 bg-white p-5 shadow-xs" aria-labelledby="admin-scope-card-title">
      <h2 id="admin-scope-card-title" className="text-base font-bold">Quản trị hệ thống &amp; Phân quyền RBAC</h2>
      {loading ? (
        <p role="status" className="mt-4 text-sm">Đang tải tài khoản…</p>
      ) : totalUsers ? (
        <div className="overview-chart">
          <RatioRing percent={Math.round(activeUsers * 100 / totalUsers)} label="Hoạt động" />
          <dl>
            <div><dt>Tổng tài khoản</dt><dd>{totalUsers}</dd></div>
            <div><dt>Đang hoạt động</dt><dd>{activeUsers}</dd></div>
            <div><dt>Đã khóa</dt><dd>{lockedUsers}</dd></div>
          </dl>
        </div>
      ) : <p className="mt-4 text-sm">Chưa có tài khoản.</p>}
    </section>
  )
}
