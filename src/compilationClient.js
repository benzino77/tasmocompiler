// Offsets count decoded JavaScript string characters, matching the server.
export const COMPILATION_SESSION_KEY = 'tasmocompiler.activeCompilation';
// Include room for the server’s terminal diagnostic when its byte cap is hit.
const MAX_LOG_LENGTH = 2 * 1024 * 1024 + 1024;

const randomId = () => {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2, '0')).join('');
};

export function readCompilationSession(storage = sessionStorage) {
  try {
    const value = JSON.parse(storage.getItem(COMPILATION_SESSION_KEY));
    if (value && typeof value.jobId === 'string' && typeof value.ownerToken === 'string' &&
        typeof value.log === 'string' && value.log.length <= MAX_LOG_LENGTH && value.features?.board) return value;
  } catch { /* Storage may be disabled or contain an incomplete previous session. */ }
  return null;
}

export class CompilationClient {
  constructor(socket, onUpdate, storage = sessionStorage) {
    this.socket = socket;
    this.onUpdate = onUpdate;
    this.storage = storage;
    this.current = readCompilationSession(storage);
    this.handlers = {
      connect: () => this.subscribe(),
      'compile:batch': (batch, acknowledge) => this.receive(batch, acknowledge),
      'compile:finished': (result, acknowledge) => this.finish(result, acknowledge),
      'compile:expired': (result) => {
        if (this.current?.jobId === result.jobId) this.reject(result.message);
      },
    };
    Object.entries(this.handlers).forEach(([event, handler]) => socket.on(event, handler));
    if (socket.connected) this.subscribe();
  }

  save() {
    try {
      if (this.current) this.storage.setItem(COMPILATION_SESSION_KEY, JSON.stringify(this.current));
      else this.storage.removeItem(COMPILATION_SESSION_KEY);
    } catch { /* Live delivery still works when browser storage is unavailable. */ }
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.current) return;
    this.save();
    this.onUpdate({ compileMessages: this.current.log });
  }

  clearSubscription() {
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retryDeadline = null;
    this.subscription = null;
  }

  subscribe() {
    const job = this.current;
    if (!job || !this.socket.connected) return;
    if (this.starting === job) {
      this.resumeAfterStart = job;
      return;
    }
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const subscription = {};
    this.subscription = subscription;
    this.socket.emit('compile:subscribe', {
      jobId: job.jobId, ownerToken: job.ownerToken, offset: job.log.length,
    }, (response) => {
      if (this.disposed || this.current !== job || this.subscription !== subscription) return;
      if (response?.ok) {
        this.retryDeadline = null;
        return;
      }
      if (response?.code === 'OWNER_CONNECTED') {
        this.retryDeadline ??= Date.now() + 15000;
        if (Date.now() < this.retryDeadline) {
          this.retryTimer = setTimeout(() => this.subscribe(), 500);
          return;
        }
      }
      this.reject(response?.message || 'Compilation is no longer available.');
    });
  }

  receive({ jobId, offset, text }, acknowledge) {
    const job = this.current;
    if (!job || job.jobId !== jobId || typeof text !== 'string' || !Number.isSafeInteger(offset) || offset < 0) return;
    const end = offset + text.length;
    if (offset > job.log.length) {
      this.subscribe();
      return;
    }
    if (end > MAX_LOG_LENGTH) return;
    // Retransmissions can overlap the data already accepted before a reconnect.
    if (end > job.log.length) job.log += text.slice(job.log.length - offset);
    acknowledge?.({ offset: end });
    if (!this.timer) this.timer = setTimeout(() => this.flush(), 100);
  }

  finish(result, acknowledge) {
    const job = this.current;
    if (!job || job.jobId !== result.jobId) return;
    if (result.endOffset !== job.log.length) {
      this.subscribe();
      return;
    }
    this.clearSubscription();
    this.flush();
    const succeeded = result.ok === true;
    this.onUpdate({
      compiling: false,
      showDownloadLinks: succeeded,
      ...(succeeded && result.flashImage && {
        flashResult: { jobId: job.jobId, ownerToken: job.ownerToken, flashImage: result.flashImage },
      }),
    });
    acknowledge?.({ offset: job.log.length });
    this.current = null;
    this.save();
  }

  reject(message) {
    this.clearSubscription();
    this.flush();
    const log = `${this.current?.log || ''}${message}\n`;
    this.current = null;
    this.save();
    this.onUpdate({ compileMessages: log, compiling: false, showDownloadLinks: false });
  }

  async start(data) {
    if (!this.socket.connected) {
      this.onUpdate({ compileMessages: 'Connect to the server before starting compilation.\n', compiling: false });
      return;
    }
    this.clearSubscription();
    const job = {
      jobId: randomId(), ownerToken: randomId(), log: '', features: data.features, version: data.version,
      configuration: { network: data.network, features: data.features, version: data.version, customParams: data.customParams, tags: data.tags },
    };
    this.current = job;
    this.starting = job;
    this.save();
    try {
      const response = await fetch('/api/v1/compile', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, jobId: job.jobId, ownerToken: job.ownerToken, socketId: this.socket.id }),
      });
      const result = await response.json();
      if (this.starting === job) this.starting = null;
      if (!this.disposed && this.current === job) {
        if (!result.ok) this.reject(result.message || 'Compilation could not be started.');
        else if (this.resumeAfterStart === job) this.subscribe();
      }
    } catch {
      if (this.starting === job) this.starting = null;
      // The POST may have reached the server. Resolve its outcome through the
      // job subscription instead of abandoning a potentially running process.
      if (!this.disposed && this.current === job) this.subscribe();
    } finally {
      if (this.resumeAfterStart === job) this.resumeAfterStart = null;
    }
  }

  dispose() {
    this.disposed = true;
    this.clearSubscription();
    clearTimeout(this.timer);
    this.save();
    Object.entries(this.handlers).forEach(([event, handler]) => this.socket.off(event, handler));
    this.socket.disconnect();
  }
}
