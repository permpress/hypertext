export const SINGLE = ['drop', 'hoist', 'split', 'retag-N-div', 'retag-N-span', 'retag-P-div', 'retag-P-span', 'wrap']
// Tried in order at each difference; the first that applies is used. `table+` first runs a rule for table parts.
export const CASCADES = ['wrap+split+retag-N-span+drop', 'split+wrap+retag-N-span+drop', 'wrap+retag-N-span+drop', 'table+split+retag-N-span+drop']
export const STRATEGIES = [...SINGLE, ...CASCADES]
