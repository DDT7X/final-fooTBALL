import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const app = createApp();

const server = app.listen(port, host, () => {
  const mode = process.env.DATA_PROVIDER?.trim().toLowerCase();
  const sourceLabel =
    mode === 'demo'
      ? 'demo fixtures'
      : mode === 'api-football' && process.env.FOOTBALL_API_KEY
        ? 'api-football'
        : 'espn (free live Premier League)';
  console.log(`FullTime listening on http://${host}:${port} — data source: ${sourceLabel}`);
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
