export const LEATHERS = [
  { id: 'caramelo', name: 'Caramelo', base: '#A86A3D', dark: '#74431F', light: '#C38654', thread: '#EBDDC2' },
  { id: 'cafe',     name: 'Café',     base: '#5B3B29', dark: '#3A2418', light: '#7A5440', thread: '#DCC7A4' },
  { id: 'oliva',    name: 'Oliva',    base: '#5F6539', dark: '#3E4324', light: '#7A814D', thread: '#E4DBBB' },
  { id: 'vinho',    name: 'Vinho',    base: '#6F2F2C', dark: '#4A1C1B', light: '#8C433D', thread: '#E7CFB2' },
  { id: 'preto',    name: 'Preto',    base: '#2B2725', dark: '#161312', light: '#3D3633', thread: '#C9A46A' },
]

export function leatherFor(id = '') {
  let h = 0
  for (const c of String(id)) {
    h = (h * 31 + c.charCodeAt(0)) >>> 0
  }
  return LEATHERS[h % LEATHERS.length]
}

export function leatherStyle(leather) {
  return {
    '--leather': leather.base,
    '--leather-dark': leather.dark,
    '--leather-light': leather.light,
    '--thread': leather.thread,
  }
}
