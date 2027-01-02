const { server, compilationJobs } = require('./server');
const { listenPort } = require('./config/config');

server.listen(listenPort, () => {
  console.log(`Server started on port ${listenPort}`);
});

let shuttingDown = false;
const shutdown = () => {
  if (shuttingDown) return;
  shuttingDown = true;
  const forceExit = setTimeout(() => process.exit(1), 10000);
  forceExit.unref();
  server.close(() => {
    Promise.resolve(compilationJobs.dispose()).finally(() => process.exit(0));
  });
  server.closeAllConnections();
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
