import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
dotenv.config();

const databaseUrl = process.env.DATABASE_URL?.trim();
const connection = databaseUrl
  ? (() => {
      const url = new URL(databaseUrl);
      if (!['mysql:', 'mysql2:'].includes(url.protocol)) {
        throw new Error('DATABASE_URL must use the mysql:// protocol');
      }

      const database = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      if (!url.hostname || !url.username || !database) {
        throw new Error('DATABASE_URL must include a host, user, and database name');
      }

      return {
        host: url.hostname,
        port: Number(url.port || 3306),
        user: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        database
      };
    })()
  : {
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'elevene11_cafe'
    };

const sslEnabled = process.env.DB_SSL
  ? process.env.DB_SSL.toLowerCase() === 'true'
  : Boolean(databaseUrl);

if (sslEnabled) {
  connection.ssl = {
    rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED?.toLowerCase() !== 'false'
  };
}

export const pool = mysql.createPool({
  ...connection,
  waitForConnections: true,
  connectionLimit: 10,
  decimalNumbers: true
});
