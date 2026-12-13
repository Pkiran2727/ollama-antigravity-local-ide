/**
 * Tracks active Ollama streaming HTTP requests by requestId and originating senderId,
 * enforcing sender-scoped cancellation, inactivity timeouts (reset on data), and cleanup.
 */
class OllamaStreamRegistry {
  constructor(inactivityTimeoutMs = 60000) {
    this.inactivityTimeoutMs = inactivityTimeoutMs;
    this.streams = new Map();
  }

  register(requestId, senderId, req, onTimeout) {
    const entry = {
      requestId,
      senderId,
      req,
      timer: null,
      cancelled: false,
    };

    const resetTimer = () => {
      if (entry.timer) clearTimeout(entry.timer);
      entry.timer = setTimeout(() => {
        if (!this.streams.has(requestId)) return;
        this.cleanup(requestId);
        try {
          if (req && typeof req.destroy === 'function') req.destroy();
        } catch {}
        if (typeof onTimeout === 'function') onTimeout();
      }, this.inactivityTimeoutMs);
    };

    entry.resetTimer = resetTimer;
    this.streams.set(requestId, entry);
    resetTimer();
    return entry;
  }

  touch(requestId) {
    const entry = this.streams.get(requestId);
    if (entry && !entry.cancelled) {
      entry.resetTimer();
    }
  }

  cancel(requestId, requesterSenderId) {
    const entry = this.streams.get(requestId);
    if (!entry) return { cancelled: false, reason: 'not_found' };
    if (entry.senderId !== requesterSenderId) {
      return { cancelled: false, reason: 'unauthorized_sender' };
    }
    entry.cancelled = true;
    this.cleanup(requestId);
    try {
      if (entry.req && typeof entry.req.destroy === 'function') {
        entry.req.destroy();
      }
    } catch {}
    return { cancelled: true };
  }

  cancelAllForSender(senderId) {
    let count = 0;
    for (const [reqId, entry] of Array.from(this.streams.entries())) {
      if (entry.senderId === senderId) {
        this.cancel(reqId, senderId);
        count++;
      }
    }
    return count;
  }

  cleanup(requestId) {
    const entry = this.streams.get(requestId);
    if (!entry) return;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    this.streams.delete(requestId);
  }
}

module.exports = { OllamaStreamRegistry };
