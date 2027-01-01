// Replaces req.body with the cleaned data, or passes a ZodError to the error handler.
export function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) return next(result.error);
    req.body = result.data;
    next();
  };
}

// Same idea for URL parameters such as /registrations/:id
export function validateParams(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.params);
    if (!result.success) return next(result.error);
    req.params = result.data;
    next();
  };
}

// Express 5 does not let us replace req.query, so the cleaned values go to req.validatedQuery.
export function validateQuery(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) return next(result.error);
    req.validatedQuery = result.data;
    next();
  };
}
