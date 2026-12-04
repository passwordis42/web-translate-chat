export function LogoMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#178074" />
      <path
        fill="#ffffff"
        d="M8 9.2h16a2 2 0 0 1 2 2v8.1a2 2 0 0 1-2 2H14.4L9.6 25.2v-3.9H8a2 2 0 0 1-2-2v-8.1a2 2 0 0 1 2-2z"
      />
    </svg>
  );
}

export function LockIcon() {
  return (
    <svg className="lock-icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="5" y="10" width="14" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8 10V7.5a4 4 0 0 1 8 0V10" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}
