/** Derive a 2–3 character uppercase code from a team name. */
export function teamInitials(name: string): string {
  const words = name.split(/[\s-]+/).filter(Boolean);
  if (words.length > 1) {
    return words
      .slice(0, 3)
      .map((word) => word[0].toUpperCase())
      .join('');
  }
  return name.slice(0, 3).toUpperCase();
}
