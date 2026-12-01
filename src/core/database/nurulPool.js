/**
 * [AI-CONTEXT]
 * Connection to NUrul_DB, the database that holds the Installation Schedule data
 * (installation_jobs, installation_ops_state, installation_seda_approvals).
 * It is a separate database from the app's own DATABASE_URL.
 * Set NURUL_DB in Railway to its connection string. When NURUL_DB is not set,
 * this exports null and callers fall back to the main pool with a warning.
 */
const { Pool } = require('pg');

function cleanConnectionString(raw) {
  // Tolerate a value pasted with surrounding quotes or spaces.
  return String(raw || '').trim().replace(/^["']+|["']+$/g, '').trim();
}

const connectionString = cleanConnectionString(process.env.NURUL_DB);

let nurulPool = null;
if (connectionString) {
  nurulPool = new Pool({
    connectionString,
    application_name: 'agent-os-installation-calendar',
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 10000,
    max: 5
  });
  nurulPool.on('error', (err) => {
    console.error('[NUrul Pool] Unexpected error on idle client', err);
  });
  console.log('[NUrul Pool] Using NURUL_DB for installation schedule data');
} else {
  console.warn('[NUrul Pool] NURUL_DB is not set: installation schedule reads use the main database');
}

module.exports = nurulPool;
