// A temporary password an administrator can read out or type over: three groups of
// four letters and digits, without characters that look alike (l/1, o/0).

const CHARACTERS = 'abcdefghjkmnpqrstuvwxyz23456789'

export function temporaryPassword(random: (n: number) => Uint32Array = randomValues): string {
  const values = random(12)
  const chars = Array.from(values, (v) => CHARACTERS[v % CHARACTERS.length])
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)].map((g) => g.join('')).join('-')
}

function randomValues(n: number): Uint32Array {
  return crypto.getRandomValues(new Uint32Array(n))
}
