export class AppError extends Error {
  constructor(message: string, public code: string = "bad_request", public status = 400) {
    super(message);
  }
}
export class ForbiddenError extends AppError {
  constructor(message = "এই কাজের অনুমতি নেই") {
    super(message, "forbidden", 403);
  }
}
export class NotFoundError extends AppError {
  constructor(message = "পাওয়া যায়নি") {
    super(message, "not_found", 404);
  }
}
export class ValidationError extends AppError {
  constructor(message: string, public fields?: Record<string, string>) {
    super(message, "validation", 422);
  }
}
export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, "conflict", 409);
  }
}
export class RateLimitError extends AppError {
  constructor(message = "অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।") {
    super(message, "rate_limited", 429);
  }
}
