const helpers = {};
let version = '100';

function __setReturnVersion(v) {
  version = v;
}

const getTcVersion = vi.fn(() => {
  return version;
});

helpers.getTcVersion = getTcVersion;
helpers.__setReturnVersion = __setReturnVersion;

module.exports = helpers;
