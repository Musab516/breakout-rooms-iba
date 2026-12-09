require('dotenv').config();

function databaseIdentity(connectionString) {
  try {
    const parsed = new URL(connectionString);
    return [
      parsed.hostname.toLowerCase(),
      decodeURIComponent(parsed.username),
      decodeURIComponent(parsed.pathname.slice(1))
    ].join('|');
  } catch {
    return null;
  }
}

function assertSafeTestDatabase(testDatabaseUrl = process.env.TEST_DATABASE_URL, appDatabaseUrl = process.env.DATABASE_URL) {
  if (!testDatabaseUrl || !appDatabaseUrl) return;
  const testIdentity = databaseIdentity(testDatabaseUrl);
  const appIdentity = databaseIdentity(appDatabaseUrl);
  if (testIdentity && testIdentity === appIdentity) {
    throw new Error('TEST_DATABASE_URL points to DATABASE_URL. Integration tests truncate data; use a separate disposable database.');
  }
}

module.exports = { assertSafeTestDatabase };
