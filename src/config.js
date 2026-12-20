require('dotenv').config();

const hasMysqlEnv = Boolean(process.env.MYSQL_URL || process.env.DB_HOST);
const dbClient = (process.env.DB_CLIENT || (hasMysqlEnv ? 'mysql' : 'sqlite')).toLowerCase();

module.exports = {
  port: Number(process.env.PORT) || 3000,
  jwtSecret: process.env.JWT_SECRET || 'trpo-pizzeria-dev-secret-2026',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '24h',
  dbClient,
  mysqlUrl: process.env.MYSQL_URL || '',
  dbHost: process.env.DB_HOST || '127.0.0.1',
  dbPort: Number(process.env.DB_PORT) || 3306,
  dbUser: process.env.DB_USER || 'root',
  dbPassword: process.env.DB_PASSWORD || '',
  dbName: process.env.DB_NAME || 'pizzeria',
  sqlitePath: process.env.SQLITE_PATH || '',
  rateWindowMs: Number(process.env.RATE_WINDOW_MS) || 60000,
  rateMax: Number(process.env.RATE_MAX) || 100,
  rateAuthMax: Number(process.env.RATE_AUTH_MAX) || 10,
  trustProxy: Number(process.env.TRUST_PROXY) || 1,
};
