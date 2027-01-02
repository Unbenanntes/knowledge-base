// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// A WebSocket client that writes the protocol by hand, so that it can break the rules.
import { once } from 'node:events';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { WebSocket } from 'ws';
import * as Y from 'yjs';

const SYNC = 0;
const AUTH = 2;
const UPDATE = 2;
const CLOSE = 7;
const DENIED = 1;

function frame(document: string, write: (encoder: encoding.Encoder) => void): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarString(encoder, document);
  write(encoder);
  return encoding.toUint8Array(encoder);
}

/** A message that inserts a text into a document. */
export function insertion(document: string, text: string): Uint8Array {
  const doc = new Y.Doc();
  doc.getText('body').insert(0, text);
  return frame(document, (encoder) => {
    encoding.writeVarUint(encoder, SYNC);
    encoding.writeVarUint(encoder, UPDATE);
    encoding.writeVarUint8Array(encoder, Y.encodeStateAsUpdate(doc));
  });
}

export class Client {
  readonly socket: WebSocket;
  /** The answers to open(), by document. */
  readonly answers = new Map<string, 'denied' | 'readonly' | 'read-write'>();
  /** The documents that the server closed, with the reason. */
  readonly closedDocuments: [document: string, reason: string][] = [];
  readonly #documents = new Map<string, Y.Doc>();
  closed: { code: number; at: number } | null = null;

  constructor(url: string, headers: Record<string, string>) {
    this.socket = new WebSocket(url, { headers });
    this.socket.on('message', (data: Buffer) => {
      const decoder = decoding.createDecoder(data);
      const document = decoding.readVarString(decoder);
      const type = decoding.readVarUint(decoder);
      if (type === AUTH) {
        const isDenied = decoding.readVarUint(decoder) === DENIED;
        const scope = decoding.readVarString(decoder) as 'readonly' | 'read-write';
        this.answers.set(document, isDenied ? 'denied' : scope);
      }
      if (type === CLOSE) this.closedDocuments.push([document, decoding.readVarString(decoder)]);
      if (type === SYNC && decoding.readVarUint(decoder) === UPDATE) {
        const doc = this.#documents.get(document) ?? new Y.Doc();
        this.#documents.set(document, doc);
        Y.applyUpdate(doc, decoding.readVarUint8Array(decoder));
      }
    });
    this.socket.on('close', (code) => {
      this.closed = { code, at: performance.now() };
    });
  }

  /** What others wrote since this client opened the document. */
  textOf(document: string): string {
    return this.#documents.get(document)?.getText('body').toJSON() ?? '';
  }

  /** Resolves when the connection is open, or with the HTTP status that refused it. */
  handshake(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.socket.once('open', () => {
        resolve(101);
      });
      this.socket.once('unexpected-response', (_request, { statusCode = 0 }) => {
        resolve(statusCode);
        this.socket.on('error', () => undefined);
        this.socket.terminate();
      });
      this.socket.once('error', reject);
    });
  }

  open(document: string): void {
    this.socket.send(
      frame(document, (encoder) => {
        encoding.writeVarUint(encoder, AUTH);
        encoding.writeVarUint(encoder, 0);
        encoding.writeVarString(encoder, '');
      }),
    );
  }

  async end(): Promise<void> {
    if (this.closed || this.socket.readyState === WebSocket.CLOSED) return;
    this.socket.terminate();
    await once(this.socket, 'close');
  }
}
