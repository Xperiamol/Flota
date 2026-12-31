let core
try {
  core = require('../native/flota_core.node')
} catch (cause) {
  throw new Error('The native core is missing or could not load. Run npm run build:native.', { cause })
}
export = core
