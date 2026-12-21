import { useState } from 'react'
import BlueMoonLogo from './BlueMoonLogo'
import PasswordToggle from './PasswordToggle'
import { useAuth } from '../hooks/useAuth'
import { UserIcon, LockIcon, AlertTriangleIcon, ArrowRightIcon } from './Icons'

export default function LoginForm({ onRegister }) {
  const { login } = useAuth()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErrorMessage('')

    if (!username.trim()) {
      setErrorMessage('Vui lòng nhập tên đăng nhập hoặc số CCCD.')
      return
    }

    if (!password) {
      setErrorMessage('Vui lòng nhập mật khẩu.')
      return
    }

    setLoading(true)
    const result = await login(username, password)
    setLoading(false)

    if (!result.success) {
      setErrorMessage(result.error)
    }
  }

  return (
    <main className="login-split-wrapper">
      <div className="login-showcase-side">
        <div>
          <strong>Chung cư BlueMoon</strong>
          <p>Quản lý căn hộ và thu phí</p>
        </div>
      </div>
      <div className="login-form-side">
        <div className="login-card-inner">
          <BlueMoonLogo />

          <div className="login-welcome-text">
            <h1>Đăng nhập tài khoản</h1>
            <p>Cư dân đăng nhập bằng số CCCD. Các tài khoản khác dùng tên đăng nhập được cấp.</p>
          </div>

          {errorMessage && (
            <div className="alert alert-error" role="alert">
              <AlertTriangleIcon size={18} className="shrink-0" />
              <div>{errorMessage}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="modern-form" aria-busy={loading} onChange={() => setErrorMessage('')}>
            <div className="form-group">
              <label htmlFor="login-username">Tên đăng nhập hoặc số CCCD</label>
              <div className="input-with-icon">
                <span className="input-icon">
                  <UserIcon size={18} />
                </span>
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  className="form-control"
                  placeholder="Số CCCD hoặc tên đăng nhập"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={loading}
                  autoComplete="username"
                  spellCheck="false"
                  autoCapitalize="none"
                  enterKeyHint="next"
                  required
                  autoFocus
                />
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="login-password">Mật khẩu</label>
              <div className="input-with-icon">
                <span className="input-icon">
                  <LockIcon size={18} />
                </span>
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  className="form-control input-has-toggle"
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  autoComplete="current-password"
                  enterKeyHint="done"
                  required
                />
                <PasswordToggle visible={showPassword} onToggle={() => setShowPassword((value) => !value)} controls="login-password" />
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-block btn-lg"
              disabled={loading}
            >
              {loading ? (
                <>
                  <span className="btn-spinner" />
                  <span>Đang xác thực…</span>
                </>
              ) : (
                <>Đăng nhập <ArrowRightIcon /></>
              )}
            </button>

            <p className="login-switch">Cư dân chưa có tài khoản? <button type="button" className="link-button" disabled={loading} onClick={onRegister}>Tạo tài khoản bằng CCCD</button></p>
          </form>
        </div>
      </div>
    </main>
  )
}
