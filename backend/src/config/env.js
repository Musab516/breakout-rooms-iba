require('dotenv').config();

function validateSecrets() {
  for (const key of ['JWT_SECRET', 'OTP_PEPPER']) {
    const value = process.env[key];
    if (!value || value.startsWith('REPLACE_') || value.length < 32) {
      throw new Error(`${key} must be set to a random secret of at least 32 characters in backend/.env`);
    }
  }
  if (process.env.JWT_SECRET === process.env.OTP_PEPPER) {
    throw new Error('JWT_SECRET and OTP_PEPPER must differ');
  }
  if (process.env.NODE_ENV === 'production') {
    const mode = process.env.EMAIL_MODE;
    if (!['smtp', 'brevo'].includes(mode)) {
      throw new Error('EMAIL_MODE must be smtp or brevo in production: console delivery does not verify email ownership');
    }
    const needed = mode === 'brevo' ? ['BREVO_API_KEY', 'MAIL_FROM'] : ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'];
    const missing = needed.filter(key => !process.env[key]);
    if (missing.length) throw new Error(`Missing ${missing.join(', ')} for EMAIL_MODE=${mode}`);
    if (!process.env.FRONTEND_URL) throw new Error('FRONTEND_URL must be set in production so the browser app is allowed to call the API');
  }
}

module.exports = { validateSecrets };
