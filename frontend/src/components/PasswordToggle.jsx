export default function PasswordToggle({ visible, onToggle, controls }) {
  return (
    <button
      type="button"
      className="btn-toggle-password"
      onClick={onToggle}
      aria-pressed={visible}
      aria-controls={controls}
      aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <path d="M2 12Q12-4 22 12Q12 28 2 12Z" />
        <circle cx="12" cy="12" r="3" />
        {visible && <path d="M3 3L21 21" />}
      </svg>
    </button>
  )
}
