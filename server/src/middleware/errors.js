export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}

export function notFound(_req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
}

export function handleError(error, _req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof ApiError) {
    const { status, code, message, details } = error;
    return res.status(status).json({ error: { code, message, details } });
  }
  if (error.code === 11000 && error.keyPattern?.email) {
    return res.status(409).json({ error: { code: 'EMAIL_IN_USE', message: 'An account already uses this email.' } });
  }
  if (['MongoServerSelectionError', 'MongoNetworkError', 'MongoNotConnectedError'].includes(error.name)) {
    return res.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Database unavailable. Try again shortly.' } });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Malformed JSON body.' } });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'BODY_TOO_LARGE', message: 'Request body exceeds the size limit.' } });
  }
  return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error.' } });
}
