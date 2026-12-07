const { failure } = require('./api');

class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

// Wraps an async handler: ApiError becomes the D4 error envelope, anything else goes to the 500 handler.
function handle(fn) {
  return async (req, res, next) => {
    try { await fn(req, res); }
    catch (err) {
      if (err instanceof ApiError) return failure(res, err.status, err.code, err.message, err.fields);
      return next(err);
    }
  };
}

function validationError(fields) {
  return new ApiError(400, 'VALIDATION_ERROR', 'Some fields are invalid.', fields);
}

module.exports = { ApiError, handle, validationError };
