export default function BlueMoonLogo({ compact = false, monochrome = false }) {
  return (
    <span className={`bluemoon-logo${compact ? ' compact' : ''}${monochrome ? ' monochrome' : ''}`}>
      <span aria-hidden="true" />
      BlueMoon
    </span>
  )
}
