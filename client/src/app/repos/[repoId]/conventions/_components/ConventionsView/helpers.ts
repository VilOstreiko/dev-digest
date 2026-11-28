export function repoShortName(fullName: string | null | undefined): string | null {
  if (!fullName) return null;
  const parts = fullName.split("/");
  return parts[parts.length - 1] || fullName;
}
