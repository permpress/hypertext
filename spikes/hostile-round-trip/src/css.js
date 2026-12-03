// Small CSS tokenizer that finds, and neutralises, anything able to load a remote byte.
// Loaded both in Node and in the page, so it assigns to a global instead of exporting.
;(() => {
  const E2 = (globalThis.E2 ??= {})
  const SAFE_DATA = /^data:(?:image\/|font\/|audio\/|video\/|application\/font|application\/x-font|,)/i
  E2.safeResource = (v) => v === '' || v.startsWith('#') || SAFE_DATA.test(v)
  const RESOURCE_FN = new Set(['url', 'src', 'image', 'image-set', '-webkit-image-set', 'cross-fade', '-webkit-cross-fade'])
  const nameChar = (c) => c !== undefined && /[A-Za-z0-9_\-\u0080-￿]/.test(c)
  const ws = (c) => c === ' ' || c === '\n' || c === '\t'
  const preprocess = (s) => s.replace(/\r\n?|\f/g, '\n').replace(/\0/g, '�').toWellFormed()
  E2.cssPreprocess = preprocess

  function escapeAt(s, i) { // s[i] is a backslash that does not precede a newline
    const m = /^[0-9a-fA-F]{1,6}/.exec(s.slice(i + 1, i + 7))
    if (m) {
      let n = parseInt(m[0], 16)
      if (!n || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) n = 0xfffd
      let end = i + 1 + m[0].length
      if (ws(s[end])) end++
      return [String.fromCodePoint(n), end]
    }
    return i + 1 < s.length ? [s[i + 1], i + 2] : ['�', i + 1]
  }
  const startsEscape = (s, i) => s[i] === '\\' && s[i + 1] !== '\n'
  function name(s, i) {
    let out = ''
    for (;;) {
      if (nameChar(s[i])) out += s[i++]
      else if (startsEscape(s, i)) { const [c, e] = escapeAt(s, i); out += c; i = e }
      else return [out, i]
    }
  }
  function string(s, i) {
    const q = s[i++]; let out = ''
    while (i < s.length) {
      if (s[i] === q) return [out, i + 1, true]
      if (s[i] === '\n') return [out, i, false]
      if (s[i] === '\\') {
        if (s[i + 1] === '\n') i += 2
        else if (i + 1 >= s.length) i++
        else { const [c, e] = escapeAt(s, i); out += c; i = e }
      } else out += s[i++]
    }
    return [out, i, false] // unterminated at end of input: still a string
  }
  function unquotedUrl(s, i) {
    let out = ''
    while (ws(s[i])) i++
    while (i < s.length) {
      if (s[i] === ')') return [out.replace(/[ \n\t]+$/, ''), i + 1]
      if (startsEscape(s, i)) { const [c, e] = escapeAt(s, i); out += c; i = e } else out += s[i++]
    }
    return [out, i]
  }

  // returns { css: neutralised text, found: [reasons] }
  E2.scanCss = (input) => {
    const s = preprocess(input), found = [], stack = []
    let out = '', i = 0
    const inResource = () => stack.some((f) => RESOURCE_FN.has(f)) && stack.at(-1) !== 'type'
    while (i < s.length) {
      const c = s[i], start = i
      if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); i = e < 0 ? s.length : e + 2; out += s.slice(start, i); continue }
      if (c === '"' || c === "'") {
        const [v, e] = string(s, i); i = e
        if (inResource() && !E2.safeResource(v)) { found.push('css-string:' + v.slice(0, 60)); out += '"data:,"' } else out += s.slice(start, i)
        continue
      }
      if (c === '@') {
        const [v, e] = name(s, i + 1)
        if (v.toLowerCase() === 'import') { found.push('css-import'); out += '@-blocked-import'; i = e; continue }
        out += s.slice(i, Math.max(e, i + 1)); i = Math.max(e, i + 1); continue
      }
      if (nameChar(c) || startsEscape(s, i)) {
        const [v, e] = name(s, i); i = e
        if (s[i] !== '(') { out += s.slice(start, i); continue }
        const fn = v.toLowerCase(); i++
        if (fn === 'url') {
          let j = i; while (ws(s[j])) j++
          if (s[j] !== '"' && s[j] !== "'") {
            const [u, end] = unquotedUrl(s, i); i = end
            if (!E2.safeResource(u)) { found.push('css-url:' + u.slice(0, 60)); out += 'url("data:,")' } else out += s.slice(start, i)
            continue
          }
        }
        if (inResource() && (fn === 'var' || fn === 'attr' || fn === 'env' || fn === 'if' || fn.startsWith('--'))) {
          found.push('css-indirect:' + fn); stack.push(fn); out += '-blocked-' + s.slice(start, i); continue
        }
        stack.push(fn); out += s.slice(start, i); continue
      }
      if (c === '(') stack.push('(')
      if (c === ')') stack.pop()
      if (c === ';' || c === '{' || c === '}') { if (!stack.length) stack.length = 0 }
      out += c; i++
    }
    return { css: out, found }
  }
})()
