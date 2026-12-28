const express = require('express');
const { rateLimit } = require('express-rate-limit');
const path = require('path');
const _ = require('lodash');
const debug = require('debug')('server');
const pkg = require('../package.json');

const app = express();

const server = require('http').createServer(app);
const io = require('socket.io')(server);

const { isGitRepoAvailable, getRepoTags, cloneRepo, pullRepo } = require('./git/git');
const { CompilationJobs } = require('./compile/jobs');
const { tasmotaRepo, userPlatformioOverrideIni, userConfigOvewrite, tasmotaMinimalBinary } = require('./config/config');

const staticPath = path.join(__dirname, '../build');
const compilationJobs = new CompilationJobs();
const downloadRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, message: 'Too many download requests, please try again later.' },
});

io.on('connection', (socket) => {
  socket.emit('message', 'Welcome stranger!\n');
  socket.on('compile:subscribe', (data, reply) => {
    const result = compilationJobs.subscribe(socket, data);
    if (typeof reply === 'function') reply(result);
  });
});
server.on('close', () => { compilationJobs.dispose(); });

app.use(express.json());
// Keep the API error response and stop dispatch after a parser failure.
app.use((err, req, res, next) => {
  if (err) {
    return res.status(400).send({ ok: false, message: 'Wrong JSON data passed.' });
  }
  next();
});

app.get('/api/v1/compile/:jobId/flash-image', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const image = compilationJobs.getFlashImage(req.params.jobId, req.get('X-Compile-Owner'));
  if (!image) return res.status(404).end();
  res.type('application/octet-stream').set('Content-Length', String(image.length)).end(image);
});

app.use(express.static(staticPath));

app.get('/api/v1/tcversion', (req, res) => {
  res.send({ ok: true, version: pkg.version });
});

app.get('/api/v1/repoavailability', (req, res) => {
  isGitRepoAvailable()
    .then((result) => {
      // res.set('Access-Control-Allow-Origin', '*').send({ result });
      res.send({ ok: true, result });
    })
    .catch((e) => {
      res.status(500).send({ ok: false, result: false, message: e.message });
    });
});

app.get('/api/v1/repotags', (req, res) => {
  getRepoTags()
    .then((tags) => {
      res.send({ ok: true, tags });
    })
    .catch((e) => {
      res.status(500).send({ ok: false, tags: [], message: e.message });
    });
});

app.get('/api/v1/clonerepo', (req, res) => {
  if (compilationJobs.active) return res.status(409).send({ ok: false, message: 'A compilation is already in progress.' });
  cloneRepo()
    .then((tags) => {
      res.send({ ok: true, tags });
    })
    .catch((e) => {
      res.status(500).send({ ok: false, tags: [], message: e.message });
    });
});

app.get('/api/v1/pullrepo', (req, res) => {
  if (compilationJobs.active) return res.status(409).send({ ok: false, message: 'A compilation is already in progress.' });
  pullRepo()
    .then((tags) => {
      res.send({ ok: true, tags });
    })
    .catch((e) => {
      res.status(500).send({ ok: false, tags: [], message: e.message });
    });
});

app.post('/api/v1/compile', (req, res) => {
  const requiredKeys = ['version', 'features', 'network'];
  if (_.isEmpty(req.body) || !requiredKeys.every((e) => e in req.body)) {
    res.status(400).send({ ok: false, message: 'Wrong JSON data passed.' });
  } else {
    const { jobId, ownerToken, socketId, ...data } = req.body;
    const socket = io.sockets.sockets.get(socketId);
    const { status, ...result } = compilationJobs.start(socket, { jobId, ownerToken }, data);
    res.status(status).send(result);
  }
});

app.get('/download/:fileName', downloadRateLimiter, (req, res) => {
  const { fileName } = req.params;
  // This route accepts one filename, never a decoded path.
  if (fileName === '.' || fileName === '..' || /[/\\\0]/.test(fileName)) {
    return res.status(400).send({ ok: false, message: 'Invalid download filename.' });
  }

  if (fileName === 'platformio_override.ini') {
    res.download(userPlatformioOverrideIni);
    return;
  }

  if (fileName === 'user_config_override.h') {
    res.download(userConfigOvewrite);
    return;
  }

  if (fileName === tasmotaMinimalBinary.split('/').pop()) {
    res.download(tasmotaMinimalBinary);
    return;
  }

  const firmwareDir = path.resolve(tasmotaRepo, 'build_output/firmware');
  const firmwareFile = path.resolve(firmwareDir, fileName);
  if (!firmwareFile.startsWith(firmwareDir + path.sep)) {
    return res.status(400).send({ ok: false, message: 'Invalid download filename.' });
  }
  res.download(firmwareFile);
});

module.exports = { server, compilationJobs };
