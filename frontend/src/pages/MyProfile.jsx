import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconArrowRight, IconCalendarEvent, IconMail, IconShieldCheck, IconUser } from '@tabler/icons-react';
import { useAuth } from '../auth/AuthContext';

function initials(name = '') {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('') || 'U';
}

function formatDate(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not available';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Karachi'
  }).format(date);
}

function Detail({ label, value, note, icon: Icon }) {
  return (
    <div className="profile-detail">
      <span className="profile-detail__icon" aria-hidden="true"><Icon size={18} stroke={1.7} /></span>
      <div className="profile-detail__content">
        <dt>{label}</dt>
        <dd>{value || 'Not available'}</dd>
        {note && <small>{note}</small>}
      </div>
    </div>
  );
}

export default function MyProfile() {
  const { session, authedRequest } = useAuth();
  const [profile, setProfile] = useState(null);
  const [state, setState] = useState({ loading: true, error: '' });

  const loadProfile = useCallback(async () => {
    setState({ loading: true, error: '' });
    const response = await authedRequest('/me');
    if (response.ok) {
      setProfile(response.data);
      setState({ loading: false, error: '' });
    } else if (response.status !== 401) {
      setState({ loading: false, error: response.error.message || 'Your profile could not be loaded.' });
    }
  }, [authedRequest]);

  useEffect(() => { loadProfile(); }, [loadProfile]);

  const user = profile || session?.user;
  const isAdmin = user?.role === 'Admin';
  const emailVerified = isAdmin || !profile ? null : Boolean(profile.emailVerified);

  return (
    <>
      <div className="page__head profile-head">
        <p className="eyebrow">ACCOUNT</p>
        <h1>My profile</h1>
        <p className="muted">Your account details for Breakout Rooms IBA.</p>
      </div>

      {state.error && (
        <div className="banner banner--error profile-error" role="alert">
          <span>{state.error}</span>
          <button type="button" className="link-btn" onClick={loadProfile}>Try again</button>
        </div>
      )}

      <section className="profile-identity panel" aria-label="Account overview">
        <div className="profile-identity__person">
          <div className="profile-avatar" aria-hidden="true">{initials(user?.name)}</div>
          <div className="profile-identity__copy">
            <p className="eyebrow">SIGNED IN AS</p>
            <h2>{state.loading && !profile ? 'Loading profile…' : user?.name || 'Account holder'}</h2>
            <p className="muted">{user?.email || 'Account details are loading'}</p>
          </div>
        </div>
        <div className="profile-identity__status">
          <span className={`profile-role${isAdmin ? ' profile-role--admin' : ''}`}>
            <IconUser size={15} />{isAdmin ? 'Administrator' : 'Student account'}
          </span>
          {emailVerified !== null && (
            <span className={`profile-verified${emailVerified ? '' : ' profile-verified--pending'}`}>
              <IconShieldCheck size={16} />{emailVerified ? 'Email verified' : 'Email not verified'}
            </span>
          )}
        </div>
      </section>

      <div className="profile-grid">
        <section className="profile-card panel" aria-labelledby="profile-contact-heading">
          <div className="profile-card__heading">
            <div><h2 id="profile-contact-heading">Personal details</h2><p className="muted">Your registered contact information.</p></div>
          </div>
          {state.loading && !profile ? <p className="loading" role="status">Loading account details…</p> : (
            <dl className="profile-details">
              <Detail label="Full name" value={profile?.name || user?.name} note="Used on booking requests" icon={IconUser} />
              <Detail label="IBA email" value={profile?.email || user?.email} note="Booking updates are sent to this address" icon={IconMail} />
            </dl>
          )}
        </section>

        <section className="profile-card panel" aria-labelledby="profile-account-heading">
          <div className="profile-card__heading">
            <div><h2 id="profile-account-heading">Account information</h2><p className="muted">Details associated with your access.</p></div>
          </div>
          {state.loading && !profile ? <p className="loading" aria-hidden="true">&nbsp;</p> : (
            <dl className="profile-details">
              {!isAdmin && <Detail label="ERP number" value={profile?.erp} note="Linked to your student account" icon={IconUser} />}
              <Detail label="Account role" value={isAdmin ? 'Administrator' : 'Student'} note={isAdmin ? 'Room and booking management access' : 'Room discovery and booking access'} icon={IconShieldCheck} />
              <Detail label="Member since" value={formatDate(profile?.createdAt)} note="Account registration date" icon={IconCalendarEvent} />
            </dl>
          )}
        </section>
      </div>

      <section className="profile-next panel" aria-label="Continue using Breakout Rooms IBA">
        <div><strong>What would you like to do?</strong><p className="muted">Pick up where you left off.</p></div>
        <div className="profile-next__links">
          <Link to="/bookings">{isAdmin ? 'Review bookings' : 'View my bookings'} <IconArrowRight size={15} /></Link>
          <Link to="/help">Account help <IconArrowRight size={15} /></Link>
        </div>
      </section>
    </>
  );
}
