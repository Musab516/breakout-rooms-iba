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
  if (process.env.NODE_ENV === 'production' && process.env.EMAIL_MODE !== 'smtp') {
    throw new Error('EMAIL_MODE=smtp is required in production: console delivery does not verify email ownership');
  }
}

module.exports = { validateSecrets };
