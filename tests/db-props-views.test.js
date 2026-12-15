// Runs new properties × views (sort · filter · group · two-way relations · row deletion) inside the app scope. The expressions are in tests/inpage/db-props-views.js.
const H = require('./lib/harness')
H.runInPage(['db-props-views.js']).then(() => process.exit(H.fails() ? 1 : 0))
