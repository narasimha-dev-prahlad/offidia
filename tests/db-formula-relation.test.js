// Runs DB properties (equations · relations · rollups · files · status groups · periods · save round-trip) inside the app scope in turn. The expressions are in tests/inpage/.
const H = require('./lib/harness')
H.runInPage(['db-formula.js', 'db-relation-rollup.js', 'db-files-status-range.js', 'db-props-roundtrip.js'], { kind: 'full+hook' }).then(() => process.exit(H.fails() ? 1 : 0))
