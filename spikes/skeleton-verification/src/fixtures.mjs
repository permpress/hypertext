export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
export const res = (mediaType, bytes = PNG, status = 'loaded') => ({ mediaType, bytes, status })
export const el = (tag, attrs = [], kids = [], extra = {}) => ({ tag, attrs, kids, ...extra })
export const page = (body, extra = {}) => ({ lang: 'en', head: [el('title', [], ['t'])], body, ...extra })
