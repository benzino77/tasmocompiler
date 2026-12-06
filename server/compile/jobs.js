const { compileCode } = require('./compile');
const { MAX_FLASH_IMAGE_BYTES, isSupportedFlashTarget } = require('./flashImage');

const GRACE_MS = 15000;
const FLUSH_MS = 50;
const MAX_LOG_BYTES = 2 * 1024 * 1024;
const MAX_FLASH_IMAGES = 4;
const FLASH_IMAGE_TTL_MS = 10 * 60 * 1000;
// At most 24 KiB of UTF-8 per packet; never split a surrogate pair.
const BATCH_CHARS = 8192;
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{16,80}$/.test(value);

class CompilationJobs {
  constructor({ run = compileCode, graceMs = GRACE_MS, flushMs = FLUSH_MS } = {}) {
    this.run = run;
    this.graceMs = graceMs;
    this.flushMs = flushMs;
    this.jobs = new Map();
    this.flashImages = new Map();
    this.active = null;
  }

  start(socket, { jobId, ownerToken }, data) {
    if (this.active) return { status: 409, ok: false, message: 'A compilation is already in progress.' };
    if (!socket?.connected || !validId(jobId) || !validId(ownerToken)) {
      return { status: 400, ok: false, message: 'Connect the compilation tab before starting compilation.' };
    }
    if (this.jobs.has(jobId) || this.flashImages.has(jobId)) {
      return { status: 409, ok: false, message: 'This compilation already exists.' };
    }
    // Completed jobs without ACK have a short grace period; also bound their count.
    if (this.jobs.size >= 16) return { status: 409, ok: false, message: 'Waiting for previous compilation results to be received.' };
    const job = {
      id: jobId, ownerToken, log: '', bytes: 0, offset: 0, controller: new AbortController(),
      running: true, expired: false, result: null, socket: null, inflight: null,
      flushTimer: null, graceTimer: null, disconnect: null, overflow: false,
    };
    this.jobs.set(jobId, job);
    this.active = job;
    this.attach(job, socket, 0);
    const sink = { emit: (event, value) => {
      if (event === 'message') this.append(job, String(value));
      if (event === 'finished') job.result = value;
    } };
    job.completion = Promise.resolve().then(() => this.run(sink, data, { signal: job.controller.signal }))
      .catch(error => {
        this.append(job, `${error.message}\n`);
        job.result = { ok: false };
      }).finally(() => {
        const { flashImage, ...result } = job.result ?? {};
        job.result = { ...result, ok: !!result.ok && !job.controller.signal.aborted };
        if (job.controller.signal.aborted) job.result.cancelled = true;
        if (!job.expired && job.result.ok && !job.result.cancelled && flashImage) {
          const metadata = this.retainFlashImage(job, flashImage);
          if (metadata) job.result.flashImage = metadata;
        }
        job.running = false;
        if (this.active === job) this.active = null;
        if (job.expired) this.remove(job);
        else this.schedule(job, true);
      });
    return { status: 200, ok: true, jobId };
  }

  retainFlashImage(job, { bytes, chipFamily, minFlashBytes }) {
    // At most 16 MiB retained. A full registry must not replace another build.
    if (this.flashImages.size >= MAX_FLASH_IMAGES || !Buffer.isBuffer(bytes) ||
        !bytes.length || bytes.length > MAX_FLASH_IMAGE_BYTES ||
        !isSupportedFlashTarget(chipFamily, minFlashBytes)) return;
    const expiresAt = Date.now() + FLASH_IMAGE_TTL_MS;
    const { id, ownerToken } = job;
    const timer = setTimeout(() => this.flashImages.delete(id), FLASH_IMAGE_TTL_MS);
    timer.unref();
    this.flashImages.set(id, { bytes, ownerToken, expiresAt, timer });
    return { chipFamily, minFlashBytes, offset: 0, expiresAt };
  }

  getFlashImage(jobId, ownerToken) {
    const image = this.flashImages.get(jobId);
    if (image && image.ownerToken === ownerToken && Date.now() < image.expiresAt) return image.bytes;
  }

  append(job, text) {
    if (job.expired || job.overflow || !text) return;
    const bytes = Buffer.byteLength(text);
    if (job.bytes + bytes > MAX_LOG_BYTES) {
      const message = '\nCompilation stopped: log exceeded the 2 MiB limit.\n';
      job.log += message;
      job.bytes += Buffer.byteLength(message);
      job.overflow = true;
      job.controller.abort();
    } else {
      job.log += text;
      job.bytes += bytes;
    }
    this.schedule(job);
  }

  subscribe(socket, request) {
    const { jobId, ownerToken, offset } = request && typeof request === 'object' ? request : {};
    const job = this.jobs.get(jobId);
    if (!job || job.expired || ownerToken !== job.ownerToken) {
      return { ok: false, message: 'Compilation is no longer available.' };
    }
    if (job.socket?.connected && job.socket !== socket) {
      return { ok: false, code: 'OWNER_CONNECTED', message: 'Compilation is open in another tab.' };
    }
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > job.log.length ||
        (offset > 0 && /[\uD800-\uDBFF]/.test(job.log[offset - 1]))) {
      return { ok: false, message: 'Invalid compilation log position.' };
    }
    this.attach(job, socket, offset);
    return { ok: true };
  }

  attach(job, socket, offset) {
    this.detach(job);
    job.socket = socket;
    job.offset = offset;
    job.disconnect = () => {
      this.detach(job);
      this.waitForOwner(job);
    };
    socket.once('disconnect', job.disconnect);
    this.schedule(job, true);
  }

  detach(job) {
    if (job.socket && job.disconnect) job.socket.off('disconnect', job.disconnect);
    clearTimeout(job.flushTimer);
    clearTimeout(job.graceTimer);
    job.flushTimer = null;
    job.graceTimer = null;
    job.inflight = null;
    job.socket = null;
    job.disconnect = null;
  }

  waitForOwner(job) {
    if (job.graceTimer || job.expired) return;
    job.graceTimer = setTimeout(() => {
      job.expired = true;
      // A tab can stop processing messages without losing its transport. Tell it
      // the outcome once cleanup finishes, rather than leave its spinner active.
      if (job.socket?.connected) job.notifySocket = job.socket;
      this.detach(job);
      if (job.running) job.controller.abort();
      else this.remove(job);
    }, this.graceMs);
  }

  schedule(job, immediate = false) {
    if (job.expired || !job.socket?.connected || job.inflight) return;
    if (immediate) {
      clearTimeout(job.flushTimer);
      job.flushTimer = null;
    }
    if (job.flushTimer) return;
    job.flushTimer = setTimeout(() => {
      job.flushTimer = null;
      this.pump(job);
    }, immediate ? 0 : this.flushMs);
  }

  pump(job) {
    if (job.expired || !job.socket?.connected || job.inflight) return;
    let event;
    let payload;
    let end = job.offset;
    if (job.offset < job.log.length) {
      end = Math.min(job.offset + BATCH_CHARS, job.log.length);
      if (end < job.log.length && /[\uD800-\uDBFF]/.test(job.log[end - 1])) end--;
      event = 'compile:batch';
      payload = { jobId: job.id, offset: job.offset, text: job.log.slice(job.offset, end) };
    } else if (!job.running) {
      event = 'compile:finished';
      payload = { ...job.result, jobId: job.id, endOffset: end };
      if (payload.flashImage && !this.getFlashImage(job.id, job.ownerToken)) delete payload.flashImage;
    } else return;
    const packet = {};
    job.inflight = packet;
    this.waitForOwner(job);
    // Socket.IO's timeout also removes its own ACK callback for abandoned packets.
    job.socket.timeout(this.graceMs).emit(event, payload, (error, reply) => {
      if (error || job.inflight !== packet || reply?.offset !== end) return;
      clearTimeout(job.graceTimer);
      job.graceTimer = null;
      job.inflight = null;
      job.offset = end;
      if (event === 'compile:finished') this.remove(job);
      else this.schedule(job, true);
    });
  }

  remove(job) {
    if (job.notifySocket?.connected) {
      job.notifySocket.emit('compile:expired', {
        jobId: job.id,
        message: 'Compilation session expired because progress was not acknowledged.',
      });
    }
    job.notifySocket = null;
    this.detach(job);
    this.jobs.delete(job.id);
    job.log = '';
    job.ownerToken = null;
  }

  async dispose() {
    for (const { timer } of this.flashImages.values()) clearTimeout(timer);
    this.flashImages.clear();
    const jobs = [...this.jobs.values()];
    for (const job of jobs) {
      job.expired = true;
      this.detach(job);
      job.controller.abort();
    }
    await Promise.all(jobs.map(job => job.completion));
    for (const job of jobs) this.remove(job);
  }
}

module.exports = { CompilationJobs, GRACE_MS, FLUSH_MS, MAX_LOG_BYTES, BATCH_CHARS };
