export function getUserInitials(name: string, email: string): string {
  return (name.trim() || email)
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toLocaleUpperCase();
}
