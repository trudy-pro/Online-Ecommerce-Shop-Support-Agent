/**
 * Thrown by requireApiUser / requireApiAdmin. withRoute() turns it into a 401
 * or 403 JSON reply. It is an expected outcome, not an alert.
 */
export class ApiAuthError extends Error {
  constructor(readonly status: 401 | 403) {
    super(status === 401 ? "unauthorized" : "forbidden");
    this.name = "ApiAuthError";
  }
}
