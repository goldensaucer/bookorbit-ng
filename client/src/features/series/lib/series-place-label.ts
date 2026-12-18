type Translate = (key: string, values?: Record<string, unknown>) => string

/** Who wrote a book. An issue of a magazine has no line of its own: its title already names the magazine and the issue. */
export function creditText(_t: Translate, { authors }: { authors: string[] }): string {
  return authors.join(', ')
}
