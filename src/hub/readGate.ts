// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * Holds a kind of read to a few in flight, and pauses it when the hub's front end says it has no room (a 429). Priority
 * reads jump ahead of queued background reads (FIFO within each tier); a caller that gives up leaves the line. One gate per client.
 */
export class ReadGate {
  private active = 0;
  private pausedUntil = 0;
  private readonly queue: { start: () => void; priority: boolean }[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly limit: number) {}

  async run<T>(
    task: () => Promise<T>,
    signal?: AbortSignal,
    options?: { priority?: boolean },
  ): Promise<T> {
    await this.slot(signal, Boolean(options?.priority));
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.pump();
    }
  }

  /** No read starts for `ms` (reads in flight go on). */
  pauseFor(ms: number): void {
    this.pausedUntil = Math.max(this.pausedUntil, Date.now() + ms);
  }

  private slot(signal?: AbortSignal, priority = false): Promise<void> {
    return new Promise((resolve, reject) => {
      const entry = {
        priority,
        start: () => {
          signal?.removeEventListener('abort', leave);
          this.active += 1;
          resolve();
        },
      };
      const leave = () => {
        const idx = this.queue.indexOf(entry);
        if (idx >= 0) this.queue.splice(idx, 1);
        reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
      };
      if (signal?.aborted) return reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      signal?.addEventListener('abort', leave, { once: true });
      if (priority) {
        const firstNormal = this.queue.findIndex((item) => !item.priority);
        if (firstNormal >= 0) this.queue.splice(firstNormal, 0, entry);
        else this.queue.push(entry);
      } else {
        this.queue.push(entry);
      }
      this.pump();
    });
  }

  private pump(): void {
    clearTimeout(this.timer);
    const wait = this.pausedUntil - Date.now();
    if (wait > 0) {
      if (this.queue.length) this.timer = setTimeout(() => this.pump(), wait);
      return;
    }
    while (this.active < this.limit && this.queue.length) this.queue.shift()!.start();
  }
}
