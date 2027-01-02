// Each message stands alone. Losing a motion update cannot affect decoding
// the next one, and no runner inherits another player's optional actions.
function packRows(rows) {
  const common = {}, columns = {}, keys = new Set()
  const items = rows.map(() => ({}))
  for (const row of rows) for (const key in row) keys.add(key)
  for (const key of keys) {
    const values = rows.map(row => row[key])
    if (values.includes(undefined)) {
      // A missing field and a null value mean different things (e.g. a lift
      // destination). Keep optional data on the individual participant.
      for (let i=0;i<items.length;i++) if (values[i] !== undefined) items[i][key] = values[i]
      continue
    }
    // Find a candidate majority in one scan. A single player jumping, driving
    // or taking damage should not repeat the default value on 49 other rows.
    let candidate, balance = 0
    for (const v of values) {
      if (!balance) candidate = v
      balance += v === candidate ? 1 : -1
    }
    let matches = 0
    if (balance && (candidate === null || typeof candidate !== 'object')) {
      for (const v of values) if (v === candidate) matches++
    }
    if (matches >= rows.length * .75) {
      common[key] = candidate
      if (matches !== items.length) {
        for (let i=0;i<items.length;i++) if (values[i] !== candidate) items[i][key] = values[i]
      }
    } else {
      // Independent values such as coordinates need only one field name.
      columns[key] = values
    }
  }
  return { common, columns, items }
}

function unpackRows(items, common, columns) {
  const rows = items.map(item => ({ ...common, ...item }))
  if (columns) {
    for (const [key,values] of Object.entries(columns)) {
      for (let i=0;i<rows.length;i++) rows[i][key] = values[i]
    }
  }
  return rows
}

export function packFrame(frame) {
  if (frame.players.length <= 14) return frame
  const { common, columns, items } = packRows(frame.players)
  const packed = { ...frame, common, columns, players:items }
  if (frame.cars?.length >= 6) {
    const fleet = packRows(frame.cars)
    packed.cars = fleet.items
    packed.fleet = { common:fleet.common, columns:fleet.columns }
  }
  return packed
}

export function unpackFrame(frame) {
  if (!frame.common) return frame
  // Also accept earlier packets with shared scalar fields only.
  const { common, columns, fleet, ...state } = frame
  state.players = unpackRows(state.players, common, columns)
  if (fleet) state.cars = unpackRows(state.cars, fleet.common, fleet.columns)
  return state
}
