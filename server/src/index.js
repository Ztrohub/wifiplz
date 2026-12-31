import 'dotenv/config';
import { app } from './app.js';
import { initDb } from './db.js';

const port = Number(process.env.PORT) || 4000;

initDb()
  .then(() => {
    app.listen(port, () => console.log(`WifiPlz API running on http://localhost:${port}`));
  })
  .catch((err) => {
    console.error('Could not connect to PostgreSQL. Check DATABASE_URL in server/.env', err.message);
    process.exit(1);
  });
