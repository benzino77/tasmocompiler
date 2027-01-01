const fs = {};

let fsStatReject = true;
let fsRemoveReject = true;
let fsWriteFileReject = false;
let retFsPathExistsSync = false;

function __setFsStatReject(reject) {
  fsStatReject = reject;
}

function __setFsRemoveReject(reject) {
  fsRemoveReject = reject;
}

function __setFsWriteFileReject(reject) {
  fsWriteFileReject = reject;
}

function __setRetFsPathExistsSync(value) {
  retFsPathExistsSync = value;
}

fs.__setFsStatReject = __setFsStatReject;
fs.__setFsRemoveReject = __setFsRemoveReject;
fs.__setFsWriteFileReject = __setFsWriteFileReject;
fs.__setRetFsPathExistsSync = __setRetFsPathExistsSync;

fs.stat = vi.fn((path) => {
  if (fsStatReject) {
    return Promise.reject();
  }
  return Promise.resolve();
});

fs.remove = vi.fn((path) => {
  if (fsRemoveReject) return Promise.reject();
  return Promise.resolve();
});

fs.pathExistsSync = vi.fn((path) => {
  return retFsPathExistsSync;
});

fs.writeFile = vi.fn((path, data) => {
  if (fsWriteFileReject) return Promise.reject();
  return Promise.resolve();
});

fs.writeFileSync = vi.fn();
fs.readFileSync = vi.fn();

module.exports = fs;
