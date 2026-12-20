/** Keep the same two-letter mark in the rail and in the task list. */
export function taskInitials(title: string): string {
  const [first, second] = title.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!first) return "?";
  const letters = Array.from(first);
  return [letters[0], second ? Array.from(second)[0] : letters[1]]
    .join("")
    .toUpperCase();
}
