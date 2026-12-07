import ThemeToggle from './ThemeToggle';

export default function AuthLayout({ children }) {
  return (
    <main className="auth">
      <div className="auth__toggle"><ThemeToggle /></div>
      <div className="auth__inner">
        <div className="brand brand--center">
          <img className="brand__mark" src="/iba-logo.png" alt="" width="30" height="30" />
          <span className="brand__name">Breakout Rooms</span>
        </div>
        {children}
        <p className="auth__foot">Institute of Business Administration, Karachi</p>
      </div>
    </main>
  );
}
