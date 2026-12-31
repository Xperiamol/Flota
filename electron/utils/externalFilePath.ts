import fs = require('node:fs');
import path = require('node:path');
import userDataPathModule = require('./userDataPath')
const { getUserDataPath } = userDataPathModule;
import mainTrModule = require('./mainTr')
const { tr } = mainTrModule;

function resolveFilePath(filePath, links = new Set()) {
  try {
    return fs.realpathSync(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const link = fs.lstatSync(filePath, { throwIfNoEntry: false });
    if (link?.isSymbolicLink()) {
      if (links.has(filePath)) throw error;
      links.add(filePath);
      return resolveFilePath(path.resolve(path.dirname(filePath), fs.readlinkSync(filePath)), links);
    }
    const parent = path.dirname(filePath);
    if (parent === filePath) throw error;
    return path.join(resolveFilePath(parent, links), path.basename(filePath));
  }
}

function externalFilePath(filePath) {
  const root = path.resolve(getUserDataPath());
  const requested = path.resolve(filePath);
  const resolved = resolveFilePath(requested);
  const inside = (base, file) => {
    const relative = path.relative(base, file);
    return !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
  };
  if (inside(root, requested) || inside(resolveFilePath(root), resolved)) {
    throw new Error(tr('应用内部文件不可访问'));
  }
  return resolved;
}

export = { externalFilePath };
