/** A readable message for any error thrown by the API client. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
