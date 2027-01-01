// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// A WebSocket client that speaks the Hocuspocus protocol by hand, so that it can break the rules.
import { once } from 'node:events';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { WebSocket } from 'ws';
import * as Y from 'yjs';

export const SYNC = 0;
export const AWARENESS = 1;
export const AUTH = 2;
export const SYNC_REPLY = 4;
export const STATELESS = 5;
export const BROADCAST_STATELESS = 6;
export const STEP1 = 0;
export const STEP2 = 1;
export const UPDATE = 2;

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function frame(name: string, write: (encoder: encoding.Encoder) => void): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarString(encoder, name);
  write(encoder);
  return encoding.toUint8Array(encoder);
}

export function syncFrame(name: string, type: number, step: number, data: Uint8Array): Uint8Array {
  return frame(name, (encoder) => {
    encoding.writeVarUint(encoder, type);
    encoding.writeVarUint(encoder, step);
    encoding.writeVarUint8Array(encoder, data);
  });
}

/** An update that inserts text at the start of the document's `body`. */
export function insertion(text: string): Uint8Array {
  const doc = new Y.Doc();
  doc.getText('body').insert(0, text);
  return Y.encodeStateAsUpdate(doc);
}

export class RawClient {
  readonly socket: WebSocket;
  readonly types: number[] = [];
  closed: { code: number; at: number } | null = null;

  constructor(url: string, headers: Record<string, string> = {}) {
    this.socket = new WebSocket(url, { headers });
    this.socket.on('error', () => undefined);
    this.socket.on('message', (data: Buffer) => {
      const decoder = decoding.createDecoder(new Uint8Array(data));
      decoding.readVarString(decoder);
      this.types.push(decoding.readVarUint(decoder));
    });
    this.socket.on('close', (code) => {
      this.closed = { code, at: performance.now() };
    });
  }

  async open(): Promise<this> {
    await once(this.socket, 'open');
    return this;
  }

  authenticate(name: string, token: string): void {
    this.socket.send(
      frame(name, (encoder) => {
        encoding.writeVarUint(encoder, AUTH);
        encoding.writeVarUint(encoder, 0);
        encoding.writeVarString(encoder, token);
        encoding.writeVarString(encoder, '4.11.0');
      }),
    );
  }
}
