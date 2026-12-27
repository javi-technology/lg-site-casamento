function clean(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function hasFirstAndLastName(raw: string): boolean {
  return clean(raw).split(' ').length >= 2;
}

export function firstName(raw: string): string {
  return clean(raw).split(' ')[0] ?? '';
}
