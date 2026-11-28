const fsMock = require('fs-extra');
const { compileCode } = require('../compile');
const { switchToBranch } = require('../../git/git');
const { spawn } = require('node:child_process');
const { minVersion } = require('../../config/config');
const { userConfigOvewrite } = require('../../config/config');

jest.mock('../../git/git', () => ({ switchToBranch: jest.fn() }));
jest.mock('node:child_process', () => ({ spawn: jest.fn() }));

const testData = {
  version: { tasmotaVersion: minVersion },
  network: {},
  features: { board: { name: 'esp8266_generic', defines: {}, platformio_entries: {} } },
  customParams: '',
};

const socket = {
  emit: jest.fn(),
};

describe('compile.js test', () => {
  describe('testing compileCode', () => {
    beforeEach(() => {
      jest.clearAllMocks();
      switchToBranch.mockResolvedValue(minVersion);
      fsMock.__setRetFsPathExistsSync(false);
      fsMock.__setFsWriteFileReject(false);
    });

    it('reports a file write failure without starting PlatformIO', async () => {
      fsMock.__setFsWriteFileReject(true);
      await compileCode(socket, testData);

      expect(fsMock.writeFile).toHaveBeenCalledWith(userConfigOvewrite, expect.any(String));
      expect(socket.emit).toHaveBeenCalledWith('message', expect.stringContaining(`Cannot write to ${userConfigOvewrite}`));
      expect(socket.emit).toHaveBeenLastCalledWith('finished', { ok: false });
      expect(spawn).not.toHaveBeenCalled();
    });

    it('reports a checkout failure without writing configuration files', async () => {
      switchToBranch.mockRejectedValueOnce(new Error('Unable to checkout'));
      await compileCode(socket, testData);

      expect(fsMock.writeFile).not.toHaveBeenCalled();
      expect(socket.emit).toHaveBeenCalledWith('message', 'Unable to checkout');
      expect(socket.emit).toHaveBeenLastCalledWith('finished', { ok: false });
      expect(spawn).not.toHaveBeenCalled();
    });
  });
});
