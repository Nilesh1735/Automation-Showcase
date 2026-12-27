/**
 * Stops a page whose database queries went unanswered, so the error page offers another try. Without this an empty
 * answer would read "No clients yet".
 */
export function mustAnswer(...answers: { error: { message: string } | null }[]) {
  for (const { error } of answers) if (error) throw new Error(`The database didn't answer (${error.message}).`);
}
