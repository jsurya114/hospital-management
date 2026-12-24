import { ZodError } from 'zod';
import { isProd } from '../config/env.js';

export function notFound(_req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resource not found' } });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid input',
        details: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      },
    });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Malformed JSON body' } });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Request too large' } });
  }
  if (err.expose) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message } });
  }
  // Unknown error: log type/message only (never request bodies, headers or tokens).
  console.error('Unhandled error:', isProd ? err.name : err.stack);
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
}
