import { ApiError } from './errors.js';

export function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map(({ path, message }) => ({
        field: path.join('.'),
        message,
      }));
      return next(new ApiError(400, 'INVALID_INPUT', 'Check the submitted information.', details));
    }
    res.locals[source] = result.data;
    next();
  };
}

export function isForeignBrowserOrigin(req) {
  const site = req.get('Sec-Fetch-Site');
  const origin = req.get('Origin');
  const publicOrigin = req.app.get('public origin');
  return Boolean((site && site !== 'same-origin' && site !== 'none') ||
    (origin && publicOrigin && origin !== publicOrigin));
}

export function protectBrowserWrites(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (isForeignBrowserOrigin(req)) {
    return next(new ApiError(403, 'CROSS_ORIGIN', 'Requests must use the application origin.'));
  }
  if (!req.is('application/json')) {
    return next(new ApiError(415, 'JSON_REQUIRED', 'Send an application/json request body.'));
  }
  next();
}
