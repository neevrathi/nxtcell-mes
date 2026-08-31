/* ==========================================================================
 * Nxtcell MES server — ws.js
 * A small, dependency-free RFC 6455 server implementation. Only what a live
 * data feed needs: text frames, ping/pong, close, and continuation frames.
 * Keeping this in-tree means the whole service installs with one dependency
 * and deploys anywhere Node runs.
 * ========================================================================== */
'use strict';
const crypto = require('crypto');
const { EventEmitter } = require('events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 4 * 1024 * 1024;

const OP = { CONT: 0x0, TEXT: 0x1, BINARY: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xa };

function accept(key) {
  return crypto.createHash('sha1').update(key + GUID).digest('base64');
}

function encode(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, data]);
}

class WsConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.fragments = [];
    this.fragmentOp = null;
    this.isAlive = true;
    this.bytesIn = 0;
    this.bytesOut = 0;

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('error', (err) => { this.emit('error', err); this.destroy(); });
    socket.on('close', () => { if (!this.closed) { this.closed = true; this.emit('close'); } });
  }

  _onData(chunk) {
    this.bytesIn += chunk.length;
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    let guard = 0;
    while (this._readFrame() && ++guard < 1000) { /* drain */ }
  }

  _readFrame() {
    const b = this.buffer;
    if (b.length < 2) return false;
    const fin = (b[0] & 0x80) !== 0;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (b.length < 4) return false;
      len = b.readUInt16BE(2); offset = 4;
    } else if (len === 127) {
      if (b.length < 10) return false;
      const big = b.readBigUInt64BE(2);
      if (big > BigInt(MAX_MESSAGE)) { this.close(1009, 'Message too large'); return false; }
      len = Number(big); offset = 10;
    }
    if (!masked) { this.close(1002, 'Client frames must be masked'); return false; }
    if (b.length < offset + 4 + len) return false;
    const mask = b.subarray(offset, offset + 4);
    offset += 4;
    const payload = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) payload[i] = b[offset + i] ^ mask[i & 3];
    this.buffer = b.subarray(offset + len);

    switch (opcode) {
      case OP.PING: this._send(OP.PONG, payload); break;
      case OP.PONG: this.isAlive = true; this.emit('pong'); break;
      case OP.CLOSE: this.close(1000, ''); break;
      case OP.TEXT:
      case OP.BINARY:
        if (fin) this._message(opcode, payload);
        else { this.fragmentOp = opcode; this.fragments = [payload]; }
        break;
      case OP.CONT:
        this.fragments.push(payload);
        if (fin) {
          const full = Buffer.concat(this.fragments);
          this.fragments = [];
          this._message(this.fragmentOp || OP.TEXT, full);
        }
        break;
      default: this.close(1002, 'Bad opcode');
    }
    return this.buffer.length >= 2;
  }

  _message(opcode, payload) {
    if (payload.length > MAX_MESSAGE) { this.close(1009, 'Message too large'); return; }
    this.isAlive = true;
    if (opcode === OP.TEXT) {
      let obj = null;
      const text = payload.toString('utf8');
      try { obj = JSON.parse(text); } catch (e) { obj = null; }
      this.emit('message', obj, text);
    } else this.emit('binary', payload);
  }

  _send(opcode, payload) {
    if (this.closed || this.socket.destroyed) return false;
    const frame = encode(opcode, payload);
    this.bytesOut += frame.length;
    try { this.socket.write(frame); return true; } catch (e) { this.destroy(); return false; }
  }

  send(obj) { return this._send(OP.TEXT, typeof obj === 'string' ? obj : JSON.stringify(obj)); }
  ping() { this.isAlive = false; return this._send(OP.PING, Buffer.alloc(0)); }

  close(code, reason) {
    if (this.closed) return;
    this.closed = true;
    const body = Buffer.alloc(2 + Buffer.byteLength(reason || ''));
    body.writeUInt16BE(code || 1000, 0);
    if (reason) body.write(reason, 2);
    try { this._sendClose(body); } catch (e) { /* noop */ }
    setTimeout(() => this.destroy(), 50);
    this.emit('close');
  }
  _sendClose(body) {
    if (this.socket.destroyed) return;
    this.socket.write(encode(OP.CLOSE, body));
  }
  destroy() {
    this.closed = true;
    try { this.socket.destroy(); } catch (e) { /* noop */ }
  }
}

/** Complete the HTTP upgrade handshake and return a WsConnection. */
function upgrade(req, socket, head) {
  const key = req.headers['sec-websocket-key'];
  if (!key || req.headers.upgrade?.toLowerCase() !== 'websocket') {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return null;
  }
  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    'Sec-WebSocket-Accept: ' + accept(key),
    '', ''
  ];
  socket.setNoDelay(true);
  socket.write(headers.join('\r\n'));
  const conn = new WsConnection(socket);
  if (head && head.length) conn._onData(head);
  return conn;
}

module.exports = { upgrade, WsConnection, encode, OP };
