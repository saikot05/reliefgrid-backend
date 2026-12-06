export const configuration = () => ({
  port: parseInt(process.env['PORT'] ?? '3001', 10),
  nodeEnv: process.env['NODE_ENV'] ?? 'development',
  databaseUrl: process.env['DATABASE_URL'] ?? '',
  frontendUrl: process.env['FRONTEND_URL'] ?? 'http://localhost:3000',
  apiPrefix: process.env['API_PREFIX'] ?? 'api/v1',
  jwt: {
    secret: process.env['JWT_ACCESS_SECRET'] ?? '',
    expiresIn: process.env['JWT_ACCESS_EXPIRES_IN'] ?? '15m',
    refreshExpiresDays: parseInt(
      process.env['JWT_REFRESH_EXPIRES_DAYS'] ?? '30',
      10,
    ),
  },
  rateLimit: {
    windowMs: parseInt(process.env['RATE_LIMIT_WINDOW_MS'] ?? '60000', 10),
    loginMax: parseInt(process.env['RATE_LIMIT_LOGIN_MAX'] ?? '5', 10),
    registerMax: parseInt(process.env['RATE_LIMIT_REGISTER_MAX'] ?? '5', 10),
    refreshMax: parseInt(process.env['RATE_LIMIT_REFRESH_MAX'] ?? '20', 10),
  },
});

export type AppConfig = ReturnType<typeof configuration>;
