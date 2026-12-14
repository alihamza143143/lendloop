import { ConvexError } from "convex/values";

// ConvexError data reaches the client, plain Error messages are redacted in
// production. So expected failures (bad input, no permission) use these, and
// the UI can show the message as is.
export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "CONFLICT";

export function fail(code: ErrorCode, message: string): never {
  throw new ConvexError({ code, message });
}
