const key = email => `resendAt:${email}`;

export function getResendAt(email) {
  try { return Number(sessionStorage.getItem(key(email))) || 0; } catch { return 0; }
}

export function setResendAt(email, seconds) {
  const at = Date.now() + seconds * 1000;
  try { sessionStorage.setItem(key(email), String(at)); } catch { /* storage unavailable */ }
  return at;
}
