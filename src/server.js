import express from 'express';
import { config } from './config.js';
import searchRouter from './routes/search.js';

const app = express();
app.use(express.json());
app.use(searchRouter);

app.get('/health', (_req, res) => res.json({ ok: true }));

app.listen(config.port, () => {
  console.log(`Listening on http://localhost:${config.port}`);
});
