const { spawn } = require('node:child_process');
const fs = require('fs-extra');
const debug = require('debug')('compile');

const { switchToBranch } = require('../git/git');
const { prepareFlashImage, captureFlashImage } = require('./flashImage');
const {
  tasmotaRepo,
  userConfigOvewrite,
  tasmotaVersionFile,
  userPlatformioOverrideIni,
  tasmotaInoFile,
} = require('../config/config');

const getTasmotaVersion = () => {
  const fileExists = fs.pathExistsSync(tasmotaVersionFile);
  const versRegexp = /const uint32_t VERSION = (.*);/gm;

  if (fileExists) {
    const file = fs.readFileSync(tasmotaVersionFile, {
      encoding: 'utf8',
      flag: 'r',
    });
    const match = [...file.matchAll(versRegexp)];
    if (match[0]) {
      return parseInt(match[0][1]);
    } else {
      throw new Error(`Cannot find Tasmota version in ${tasmotaVersionFile}.`);
    }
  } else {
    throw new Error(`${tasmotaVersionFile} does not exists.`);
  }
};

const getImageName = (socket, name) => {
  const fileExists = fs.pathExistsSync(tasmotaInoFile);
  const imageNameRegexp = /char image_name\[(.*)\];/gm;
  const codeImageStr = `TasmoCompiler-${name}`;
  let retValue = '';
  let messageToEmit = `${tasmotaInoFile} does not exists. The CODE_IMG_STR will not be set.\n`;

  if (fileExists) {
    const file = fs.readFileSync(tasmotaInoFile, {
      encoding: 'utf8',
      flag: 'r',
    });

    const match = [...file.matchAll(imageNameRegexp)];
    messageToEmit = `Cannot find image_name length in ${tasmotaInoFile}.\n`;

    if (match[0]) {
      // take care of space for null termination
      const maxLength = parseInt(match[0][1]) - 1;
      messageToEmit = `codeImageStr(${codeImageStr}[${codeImageStr.length}]) length exceeded image_name[${maxLength}] limit.\n`;

      if (codeImageStr.length <= maxLength) {
        retValue = `#ifdef CODE_IMAGE_STR\n  #undef CODE_IMAGE_STR\n#endif\n#define CODE_IMAGE_STR "${codeImageStr}"\n\n`;
        messageToEmit = '';
      }
    } // findImageName
  } // fileExists

  socket.emit('message', messageToEmit);
  return retValue;
};

const createUserDefines = (data) => {
  let userDefines = [];
  Object.keys(data).forEach((e) => {
    // only uppercase keys are those which are important to place in user_config_overwrite.h
    // lowercase keys are 'helpers'
    const f = e[0].toLowerCase();
    if (f !== e[0]) {
      if (data[e] === true) {
        userDefines.push(`#ifdef ${e}\n  #undef ${e}\n#endif\n#define ${e}\n\n`);
        return;
      }
      if (data[e] === false) {
        userDefines.push(`#ifdef ${e}\n  #undef ${e}\n#endif\n\n`);
        return;
      }
      if (data[e] !== '') {
        if (['STA_PASS1', 'STA_SSID1', 'WIFI_DNS', 'WIFI_GATEWAY', 'WIFI_IP_ADDRESS', 'WIFI_SUBNETMASK'].includes(e)) {
          userDefines.push(`#ifdef ${e}\n  #undef ${e}\n#endif\n#define ${e}\t"${data[e]}"\n\n`);
        } else {
          userDefines.push(`#ifdef ${e}\n  #undef ${e}\n#endif\n#define ${e}\t${data[e]}\n\n`);
        }
      }
    }
  });

  return userDefines;
};

const getFeaturePlatformioEntries = (data) => {
  let platformioEntries = {};

  Object.keys(data).forEach((e) => {
    if (e.includes('platformio_entries#')) {
      if (data[e].build_flags) {
        platformioEntries.build_flags = platformioEntries.build_flags
          ? `${platformioEntries.build_flags} ${data[e].build_flags}`
          : `${data[e].build_flags}`;
      }
      if (data[e].lib_extra_dirs) {
        // lib_extra_dirs is an array
        platformioEntries.lib_extra_dirs = platformioEntries.lib_extra_dirs
          ? platformioEntries.lib_extra_dirs.concat(data[e].lib_extra_dirs)
          : data[e].lib_extra_dirs;
      }
      if (data[e].lib_ignore) {
        // lib_ignore is an array
        platformioEntries.lib_ignore = platformioEntries.lib_ignore
          ? platformioEntries.lib_ignore.concat(data[e].lib_ignore)
          : data[e].lib_ignore;
      }
    }
  });

  return platformioEntries;
};

const throwIfCancelled = (signal) => {
  if (signal?.aborted) throw new Error('Compilation cancelled.');
};

const prepareFiles = async (socket, data, signal) => {
  const { network, features, version, customParams } = data;
  await switchToBranch(data.version.tasmotaVersion);
  throwIfCancelled(signal);

  // user_config_override.h file
  const userDefinesNetwork = createUserDefines(network);
  const userDefinesFeatures = createUserDefines(features);
  const userDefinesBoard = createUserDefines(features.board.defines);
  const userDefinesVersion = createUserDefines(version);
  const outputOverwrites =
    '#ifndef _USER_CONFIG_OVERRIDE_H_\n' +
    '#define _USER_CONFIG_OVERRIDE_H_\n\n' +
    `${getImageName(socket, features.board.name)}` +
    `${userDefinesNetwork.join('')}` +
    `${userDefinesFeatures.join('')}` +
    `${userDefinesBoard.join('')}` +
    `${userDefinesVersion.join('')}` +
    `${customParams}\n` +
    '#endif\n';

  try {
    await fs.writeFile(userConfigOvewrite, outputOverwrites);
    debug(`Successfully write ${userConfigOvewrite}`);
  } catch (e) {
    throw new Error(`Cannot write to ${userConfigOvewrite}: ${e}`);
  }

  throwIfCancelled(signal);

  // platformio.ini file
  const featurePlatformioEntries = getFeaturePlatformioEntries(features);

  const commonBuildFlags = features.board.name.includes('esp32')
    ? // eslint-disable-next-line
      '${env:tasmota32_base.build_flags}'
    : // eslint-disable-next-line
      '${common.build_flags}';

  const { platformio_entries } = features.board;

  Object.keys(featurePlatformioEntries).forEach((e) => {
    if (platformio_entries[e]) {
      if (Array.isArray(platformio_entries[e])) {
        // remove duplicates with Set
        platformio_entries[e] = [...new Set(platformio_entries[e].concat(featurePlatformioEntries[e]))];
      } else {
        platformio_entries[e] = `${platformio_entries[e]} ${featurePlatformioEntries[e]}`;
      }
    } else {
      platformio_entries[e] = featurePlatformioEntries[e];
    }

    if (e === 'build_flags' && !platformio_entries[e].includes(commonBuildFlags)) {
      platformio_entries[e] = `${commonBuildFlags} ${platformio_entries[e]}`;
    }
  });

  const platformioEnvCustom = Object.keys(platformio_entries)
    .map(
      (e) =>
        `${e} = ${Array.isArray(platformio_entries[e]) ? platformio_entries[e].join('\n\t') : platformio_entries[e]}`,
    )
    .join('\n');

  const platformioContent =
    '[platformio]\n' +
    `default_envs = ${features.board.platformio_env_name}\n\n` +
    `[env:${features.board.platformio_env_name}]\n` +
    `${platformioEnvCustom}\n`;

  try {
    await fs.writeFileSync(userPlatformioOverrideIni, platformioContent);
  } catch (e) {
    throw new Error(`Cannot write new content to ${userPlatformioOverrideIni} file\n${e}\n`);
  }
};

// The job manager owns buffering and transport. This layer only streams process
// output and does not resolve until preparation/process cleanup has completed.
const compileCode = async (socket, data, { signal } = {}) => {
  const output = (text) => {
    socket.emit('message', text);
    debug(text);
  };

  try {
    throwIfCancelled(signal);
    await prepareFiles(socket, data, signal);
    const flashSource = await prepareFlashImage(tasmotaRepo, data.features.board.platformio_env_name);
    throwIfCancelled(signal);

    const processResult = await new Promise((resolve) => {
      const child = spawn('pio', ['run'], {
        cwd: tasmotaRepo,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let closed = false;
      let finished = false;
      let failed = false;
      let cancelled = false;
      let exitCode = null;
      let stopping = false;
      let killTimer;

      const finish = () => {
        if (!closed || stopping || finished) return;
        finished = true;
        clearTimeout(killTimer);
        signal?.removeEventListener('abort', cancel);
        resolve({ cancelled, exitCode, ok: !cancelled && !failed && exitCode === 0 });
      };

      const signalGroup = (name) => {
        try {
          process.kill(-child.pid, name);
          return true;
        } catch (error) {
          if (error.code !== 'ESRCH') output(`Cannot stop compiler process group: ${error.message}\n`);
          return error.code !== 'ESRCH';
        }
      };

      const groupExists = () => {
        try {
          process.kill(-child.pid, 0);
          return true;
        } catch (error) {
          return error.code !== 'ESRCH';
        }
      };

      const cancel = () => {
        if (cancelled || finished) return;
        cancelled = true;
        if (!child.pid) return; // Failed spawn still emits close.
        stopping = true;
        if (process.platform === 'win32') {
          // taskkill includes toolchain descendants, unlike child.kill().
          const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore',
          });
          killer.once('error', (error) => output(`Cannot stop compiler process tree: ${error.message}\n`));
          killer.once('close', () => {
            stopping = false;
            finish();
          });
          return;
        }
        if (!signalGroup('SIGTERM')) {
          stopping = false;
          finish();
          return;
        }
        // The PIO parent can exit before a compiler that ignores SIGTERM.
        // Keep the job occupied through escalation even if parent close arrives.
        killTimer = setTimeout(() => {
          signalGroup('SIGKILL');
          stopping = false;
          finish();
        }, 2000);
      };

      for (const stream of [child.stdout, child.stderr]) {
        // Readable's decoder preserves UTF-8 characters split across chunks.
        stream.setEncoding('utf8');
        stream.on('data', output);
      }
      child.once('error', (error) => {
        failed = true;
        output(`${error.message}\n`);
      });
      // close follows drained stdio; exit can precede the final output.
      child.once('close', (code) => {
        closed = true;
        exitCode = code;
        if (cancelled && stopping && process.platform !== 'win32' && !groupExists()) {
          clearTimeout(killTimer);
          stopping = false;
        }
        finish();
      });
      signal?.addEventListener('abort', cancel, { once: true });
      if (signal?.aborted) cancel();
    });

    // CompilationJobs keeps its worktree lock until this function resolves.
    const flashImage = processResult.ok && flashSource && !signal?.aborted
      ? await captureFlashImage(flashSource) : undefined;
    const cancelled = processResult.cancelled || signal?.aborted;
    output(cancelled ? 'Compilation cancelled.\n' : `Finished. Exit code: ${processResult.exitCode}.\n`);
    socket.emit('finished', {
      ok: !cancelled && processResult.ok,
      ...(cancelled ? { cancelled: true } : {}),
      ...(!cancelled && flashImage ? { flashImage } : {}),
    });
  } catch (error) {
    output(error.message);
    socket.emit('finished', {
      ok: false,
      ...(signal?.aborted ? { cancelled: true } : {}),
    });
  }
};

module.exports = {
  compileCode,
};
