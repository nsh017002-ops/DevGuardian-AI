import { createApp } from './app';
import { getPort } from './utils/env';
import { logger } from './utils/logger';

const app = createApp();
const port = getPort();

app.listen(port, () => {
  logger.info(`DevGuardian-AI backend listening on http://localhost:${port}`);
});
