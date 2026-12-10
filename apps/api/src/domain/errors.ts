/** A business-rule rejection. Message text mirrors legacy doc 08 so users see familiar errors. */
export class Rejection extends Error {
  constructor(message: string, readonly status = 422) {
    super(message);
    this.name = 'Rejection';
  }
}

export function requireThat(condition: unknown, message: string, status?: number): asserts condition {
  if (!condition) throw new Rejection(message, status);
}
