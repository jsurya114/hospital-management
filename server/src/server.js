import { env } from './config/env.js';
import { createApp } from './app.js';

const app = createApp();
app.listen(env.PORT, () => {
  if (env.OTP_DEMO_MODE) console.warn('WARNING: OTP_DEMO_MODE is on. Login codes are returned by the API. For testing only.');
  console.log(`API listening on port ${env.PORT} (${env.NODE_ENV})`);
});
