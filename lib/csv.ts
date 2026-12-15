/** Read one CSV record, including quoted separators and doubled quotes. */
export function splitCsv(line: string, separator = ","): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (c === '"') quoted = false;
      else current += c;
    } else if (c === '"') quoted = true;
    else if (c === separator) {
      out.push(current);
      current = "";
    } else current += c;
  }
  out.push(current);
  return out;
}
