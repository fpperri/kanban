'use strict';
// What the stores that answer the page share. StatusError is a refusal that carries its HTTP
// status: the group, logbook, scratchpad and settings stores throw it, and the server answers
// every one with its status and message from a single catch. posix writes a path with `/`.
// replaceFile is the rename that ends every store's write.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class StatusError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'StatusError';
    this.status = status;
  }
}

const posix = (p) => p.split(path.sep).join('/');

// A short version of a text, for a change that names the text it read (a 409 when it has changed since).
const versionOf = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);

// Puts a written `tmp` in the place of `file`. Windows refuses the rename for as long as another program (a virus
// scanner, an editor, a sync tool) has the file open to read, which is a few milliseconds as a rule, so a refusal is
// tried again, ten times in about half a second, before it fails the save.
const HELD = new Set(['EPERM', 'EACCES', 'EBUSY']);

function replaceFile(tmp, file) {
  for (let tries = 1; ; tries++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      if (!HELD.has(e.code) || tries > 10) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, tries * 10);
    }
  }
}

module.exports = { StatusError, posix, versionOf, replaceFile };
