import native = require('./nativeCore')

export = {
  async writeZip(dest, entries) { return native.zipWrite(dest, entries) },
  async listZip(file) { return native.zipList(file) },
  async extractZip(file, names, into) { return native.zipExtract(file, names, into) },
}
