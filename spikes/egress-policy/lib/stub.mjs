// The stub resolver: table[name] is a list of answers, one per lookup of that name; the last repeats.
export function makeStub(table) {
  const calls = new Map()
  return {
    lookup(name) {
      const key = name.toLowerCase().replace(/\.$/, '')
      const n = calls.get(key) ?? 0
      calls.set(key, n + 1)
      const seq = table[key]
      return seq ? seq[Math.min(n, seq.length - 1)] : []
    },
    calls,
  }
}
