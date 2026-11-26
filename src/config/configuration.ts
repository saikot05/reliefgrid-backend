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
});

export type AppConfig = ReturnType<typeof configuration>;
