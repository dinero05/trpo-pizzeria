const app = require('./app');
const config = require('./config');
const db = require('./db');

async function start() {
  await db.initDb();
  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`Сервер запущен: http://localhost:${config.port} (DB: ${db.getDbInfo().client})`);
  });

  const shutdown = async (signal) => {
    console.log(`Получен сигнал ${signal}, завершение работы...`);
    server.close(async () => {
      await db.closeDb();
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  console.error('Ошибка запуска сервера:', err);
  process.exit(1);
});
