const Module = require('node:module');
const path = require('node:path');

const serverRoot = path.resolve(__dirname, '..');
const serverPrefix = `${serverRoot}${path.sep}`;
const originalLoad = Module._load;
const mocks = new Map();
let hooked = false;

function normalizeId(request, fromDir) {
  if (request.startsWith('.') || path.isAbsolute(request)) {
    return require.resolve(path.resolve(fromDir, request));
  }
  return request;
}

function ensureHook() {
  if (hooked) return;
  hooked = true;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (parent?.filename?.startsWith(serverPrefix)) {
      if (mocks.has(request)) return mocks.get(request);
      if (request.startsWith('node:') && mocks.has(request.slice(5))) {
        return mocks.get(request.slice(5));
      }
      if (!request.startsWith('node:') && mocks.has(`node:${request}`)) {
        return mocks.get(`node:${request}`);
      }
      if (request.startsWith('.') || path.isAbsolute(request)) {
        const resolved = Module._resolveFilename(request, parent, isMain);
        if (mocks.has(resolved)) return mocks.get(resolved);
      }
    }
    return originalLoad.apply(this, arguments);
  };
}

function mockModule(fromDir, request, exportsValue) {
  ensureHook();
  const key = normalizeId(request, fromDir);
  mocks.set(key, exportsValue);
  if (path.isAbsolute(key) && require.cache[key]) {
    delete require.cache[key];
  }
  return exportsValue;
}

function restoreMocks() {
  mocks.clear();
  if (hooked) {
    Module._load = originalLoad;
    hooked = false;
  }
}

module.exports = { mockModule, restoreMocks };
