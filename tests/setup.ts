process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.DATABASE_URL ??= 'postgresql://postgres:postgres@localhost:5432/fitsixes_test';
process.env.JWT_SECRET ??= 'test-jwt-secret-key-that-is-at-least-32-chars';
process.env.COOKIE_SECRET ??= 'test-cookie-secret-key-that-is-at-least-32-chars';
process.env.FRONTEND_URL ??= 'http://localhost:3000';
process.env.CORS_ORIGIN ??= 'http://localhost:3000';
