let indexField = require('./lexical').indexField
let nativeAvailable = false

if (process.env.FLOTA_DISABLE_NATIVE !== '1') {
  try {
    indexField = require('../../native/flota_core.node').indexField
    nativeAvailable = true
  } catch {
    // The native addon is optional.
  }
}

module.exports = { indexField, nativeAvailable }
