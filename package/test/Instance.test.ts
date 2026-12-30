import { afterEach, describe, it, expect, vi } from 'vitest';
import mitt from 'mitt';
import * as Instance from '../src/instance/index.js';
import { createProcess, type EventTypes } from '../src/runtime/process.js';

/** Creates a fake instance that resolves start/stop via callbacks. */
function fakeInstance(options?: { startDelay?: number; stopDelay?: number }) {
  const { startDelay = 0, stopDelay = 0 } = options || {};

  let startCb: (() => void) | undefined;
  let stopCb: (() => void) | undefined;

  const instance = Instance.define((parameters?: { port?: number }) => ({
    name: 'fake',
    host: 'localhost',
    port: parameters?.port ?? 3000,
    async start({ emitter }) {
      await new Promise<void>(resolve => {
        if (startDelay > 0) {
          setTimeout(() => {
            emitter.emit('listening', undefined);
            resolve();
          }, startDelay);
        } else {
          startCb = () => {
            emitter.emit('listening', undefined);
            resolve();
          };
        }
      });
    },
    async stop() {
      await new Promise<void>(resolve => {
        if (stopDelay > 0) {
          setTimeout(resolve, stopDelay);
        } else {
          stopCb = resolve;
        }
      });
    },
  }));

  return {
    instance,
    resolveStart: () => startCb?.(),
    resolveStop: () => stopCb?.(),
  };
}

afterEach(() => vi.useRealTimers());

describe('Instance', () => {
  describe('define', () => {
    it('creates an instance with correct defaults', () => {
      const { instance } = fakeInstance();
      const inst = instance();
      expect(inst.name).toBe('fake');
      expect(inst.host).toBe('localhost');
      expect(inst.port).toBe(3000);
      expect(inst.status).toBe('idle');
    });

    it('accepts parameters', () => {
      const { instance } = fakeInstance();
      const inst = instance({ port: 4000 });
      expect(inst.port).toBe(4000);
    });

    it('never guesses option-shaped parameters', async () => {
      const factory = Instance.define((parameters?: {
        messageBuffer?: number;
        timeout?: number;
      }) => ({
        name: 'explicit-arguments',
        host: 'localhost',
        port: parameters?.timeout ?? 3000,
        parameterMessageBuffer: parameters?.messageBuffer,
        async start({ emitter }) {
          emitter.emit('message', 'first');
          emitter.emit('message', 'second');
          emitter.emit('listening', undefined);
        },
        async stop() {},
      }));

      const inst = factory(
        { timeout: 4000, messageBuffer: 99 },
        { messageBuffer: 1 },
      );
      await inst.start();

      expect(inst.port).toBe(4000);
      expect(inst.parameterMessageBuffer).toBe(99);
      expect(inst.messages.get()).toEqual(['second']);
    });

    it('preserves extra property descriptors from the definition', () => {
      let value = 1;
      const instance = Instance.define(() => ({
        name: 'descriptors',
        host: 'localhost',
        port: 3000,
        get currentValue() { return value; },
        setValue(next: number) { value = next; },
        async start() {},
        async stop() {},
      }));

      const inst = instance();
      expect(Object.getOwnPropertyDescriptor(inst, 'currentValue')?.get).toBeTypeOf('function');
      expect(inst.currentValue).toBe(1);
      inst.setValue(2);
      expect(inst.currentValue).toBe(2);
    });

    it('does not let definition properties replace managed instance members', () => {
      const instance = Instance.define(() => ({
        name: 'reserved-members',
        host: 'localhost',
        port: 3000,
        status: 'raw-status',
        messages: 'raw-messages',
        restart: 'raw-restart',
        on: 'raw-on',
        off: 'raw-off',
        async start() {},
        async stop() {},
      }));

      const inst = instance();
      expect(inst.status).toBe('idle');
      expect(inst.messages.get).toBeTypeOf('function');
      expect(inst.restart).toBeTypeOf('function');
      expect(inst.on).toBeTypeOf('function');
      expect(inst.off).toBeTypeOf('function');
    });

    it('preserves symbol-keyed definition properties', () => {
      const marker = Symbol('marker');
      const instance = Instance.define(() => ({
        name: 'symbol-descriptor',
        host: 'localhost',
        port: 3000,
        [marker]: 'preserved',
        async start() {},
        async stop() {},
      }));

      expect(instance()[marker]).toBe('preserved');
    });
  });

  describe('lifecycle', () => {
    it('start → started', async () => {
      const { instance } = fakeInstance({ startDelay: 10 });
      const inst = instance();

      expect(inst.status).toBe('idle');
      const result = await inst.start();
      expect(inst.status).toBe('started');
      expect(result).toBeUndefined();
    });

    it('stop → stopped', async () => {
      const { instance } = fakeInstance({ startDelay: 10, stopDelay: 10 });
      const inst = instance();

      await inst.start();
      expect(inst.status).toBe('started');

      await inst.stop();
      expect(inst.status).toBe('stopped');
    });

    it('restart cycles through stop → start', async () => {
      const { instance } = fakeInstance({ startDelay: 10, stopDelay: 10 });
      const inst = instance();

      await inst.start();
      expect(inst.status).toBe('started');

      await inst.restart();
      expect(inst.status).toBe('started');
    });

    it('throws when starting a non-idle/stopped instance', async () => {
      const { instance } = fakeInstance({ startDelay: 10 });
      const inst = instance();
      await inst.start();

      await expect(inst.start()).rejects.toThrow('not in an idle or stopped state');
    });

    it('throws when stopping a starting instance', async () => {
      const { instance, resolveStart } = fakeInstance();
      const inst = instance();

      const startPromise = inst.start();
      expect(inst.status).toBe('starting');

      await expect(inst.stop()).rejects.toThrow('is starting');

      resolveStart();
      await startPromise;
    });

    it('deduplicates concurrent start calls', async () => {
      const { instance } = fakeInstance({ startDelay: 50 });
      const inst = instance();

      const p1 = inst.start();
      const p2 = inst.start();

      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1).toBe(r2);
    });

    it('deduplicates concurrent stop calls', async () => {
      const { instance } = fakeInstance({ startDelay: 10, stopDelay: 50 });
      const inst = instance();
      await inst.start();

      const p1 = inst.stop();
      const p2 = inst.stop();
      await Promise.all([p1, p2]);

      expect(inst.status).toBe('stopped');
    });

    it('can restart after stop', async () => {
      const { instance } = fakeInstance({ startDelay: 10, stopDelay: 10 });
      const inst = instance();

      await inst.start();
      await inst.stop();
      expect(inst.status).toBe('stopped');

      await inst.start();
      expect(inst.status).toBe('started');
    });

    it('retries successfully after a failed start', async () => {
      let attempt = 0;

      const instance = Instance.define(() => ({
        name: 'flaky',
        host: 'localhost',
        port: 3000,
        async start({ emitter }) {
          attempt++;
          if (attempt === 1) throw new Error('boom');
          emitter.emit('listening', undefined);
        },
        async stop() {},
      }));

      const inst = instance();

      await expect(inst.start()).rejects.toThrow('boom');
      expect(inst.status).toBe('idle');

      await inst.start();
      expect(inst.status).toBe('started');
    });

    it('leaves the instance recoverable and stops the child after a start timeout', async () => {
      vi.useFakeTimers();
      let stopCalls = 0;
      let hang = true;

      const instance = Instance.define(() => ({
        name: 'hangs',
        host: 'localhost',
        port: 3000,
        async start({ emitter }) {
          if (hang) await new Promise(() => {}); // never resolves
          emitter.emit('listening', undefined);
        },
        async stop() {
          stopCalls++;
        },
      }));

      const inst = instance(undefined, { timeout: 50 });
      const startOperation = inst.start();
      const startFailure = expect(startOperation).rejects.toThrow('failed to start in time');
      await vi.advanceTimersByTimeAsync(50);

      await startFailure;
      expect(inst.status).toBe('idle');
      expect(stopCalls).toBe(1); // best-effort teardown of the hung child

      hang = false;
      await inst.start();
      expect(inst.status).toBe('started');
    });

    it('does not allow a retry while timeout cleanup is still running', async () => {
      vi.useFakeTimers();
      let finishStop: (() => void) | undefined;
      let receivedSignal: AbortSignal | undefined;

      const instance = Instance.define(() => ({
        name: 'cleanup-race',
        host: 'localhost',
        port: 3000,
        async start({ signal }) {
          receivedSignal = signal;
          await new Promise<void>((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          });
        },
        async stop({ emitter }) {
          emitter.emit('exit', 0);
          await new Promise<void>(resolve => { finishStop = resolve; });
        },
      }));

      const inst = instance(undefined, { timeout: 20 });
      const startOperation = inst.start();
      const startFailure = expect(startOperation).rejects.toThrow('failed to start in time');
      await vi.advanceTimersByTimeAsync(20);
      await startFailure;

      expect(receivedSignal?.aborted).toBe(true);
      expect(inst.status).toBe('stopping');
      await expect(inst.start()).rejects.toThrow('Status: stopping');

      const joinedCleanup = inst.stop();
      finishStop?.();
      await joinedCleanup;
      expect(inst.status).toBe('idle');
    });

    it('keeps starts blocked and allows teardown retry after start cleanup fails', async () => {
      vi.useFakeTimers();
      let stopCalls = 0;

      const instance = Instance.define(() => ({
        name: 'failed-start-cleanup',
        host: 'localhost',
        port: 3000,
        async start({ signal }) {
          await new Promise<void>((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          });
        },
        async stop() {
          stopCalls++;
          if (stopCalls === 1) throw new Error('cleanup failed');
        },
      }));

      const inst = instance(undefined, { timeout: 20 });
      const startOperation = inst.start();
      const startFailure = expect(startOperation).rejects.toThrow('failed to start in time');
      await vi.advanceTimersByTimeAsync(20);
      await startFailure;

      expect(inst.status).toBe('stopping');
      await expect(inst.start()).rejects.toThrow('Status: stopping');
      await inst.stop();
      expect(stopCalls).toBe(2);
      expect(inst.status).toBe('stopped');
    });

    it('accepts zero and empty endpoint values from the runtime', async () => {
      const instance = Instance.define(() => ({
        name: 'endpoint',
        host: 'localhost',
        port: 3000,
        async start({ emitter, setEndpoint }) {
          setEndpoint?.({ host: '', port: 0 });
          emitter.emit('listening', undefined);
        },
        async stop() {},
      }));

      const inst = instance();
      await inst.start();
      expect(inst.host).toBe('');
      expect(inst.port).toBe(0);
    });

    it('waits for timed-out stop cleanup before restarting', async () => {
      vi.useFakeTimers();
      let finishStop: (() => void) | undefined;
      let startCalls = 0;
      const instance = Instance.define(() => ({
        name: 'slow-stop',
        host: 'localhost',
        port: 3000,
        async start({ emitter }) {
          startCalls++;
          emitter.emit('listening', undefined);
        },
        async stop({ emitter }) {
          emitter.emit('exit', 0);
          await new Promise<void>(resolve => { finishStop = resolve; });
        },
      }));

      const inst = instance(undefined, { timeout: 20 });
      await inst.start();
      const stopOperation = inst.stop();
      const stopFailure = expect(stopOperation).rejects.toThrow('failed to stop in time');
      await vi.advanceTimersByTimeAsync(20);
      await stopFailure;

      const restartOperation = inst.restart();
      expect(inst.status).toBe('restarting');
      expect(startCalls).toBe(1);

      finishStop?.();
      await restartOperation;
      expect(startCalls).toBe(2);
      expect(inst.status).toBe('started');
    });

    it('isolates stale start attempt callbacks, events, and late rejections after timeout', async () => {
      vi.useFakeTimers();
      let attempt = 0;
      let stopCalls = 0;
      let staleContext: Instance.InstanceStartContext | undefined;
      let rejectAttempt1: ((reason: Error) => void) | undefined;

      const instance = Instance.define(() => ({
        name: 'stale-attempt',
        host: 'localhost',
        port: 3000,
        async start(context) {
          attempt++;
          if (attempt === 1) {
            staleContext = context;
            await new Promise<void>((_resolve, reject) => {
              rejectAttempt1 = reject;
            });
            return;
          }
          context.setEndpoint?.({ port: 4321 });
          context.emitter.emit('message', 'fresh');
          context.emitter.emit('listening', undefined);
        },
        async stop() {
          stopCalls++;
        },
      }));

      const inst = instance(undefined, { timeout: 20 });
      const firstStart = inst.start();
      const firstFailure = expect(firstStart).rejects.toThrow('failed to start in time');
      await vi.advanceTimersByTimeAsync(20);
      await firstFailure;

      expect(inst.status).toBe('idle');
      expect(stopCalls).toBe(1);

      await inst.start();
      expect(inst.status).toBe('started');
      expect(inst.port).toBe(4321);
      expect(inst.host).toBe('localhost');

      const unhandledRejections: unknown[] = [];
      const onUnhandledRejection = (reason: unknown) => {
        unhandledRejections.push(reason);
      };
      const externalMessages: string[] = [];
      let externalListening = 0;
      let externalExits = 0;
      const onMessage = (message: string) => { externalMessages.push(message); };
      const onListening = () => { externalListening++; };
      const onExit = () => { externalExits++; };

      process.on('unhandledRejection', onUnhandledRejection);
      inst.on('message', onMessage);
      inst.on('listening', onListening);
      inst.on('exit', onExit);

      try {
        staleContext!.setEndpoint?.({ host: 'stale', port: 9999 });
        staleContext!.setStartDiagnostics({ phase: 'stale' });
        staleContext!.emitter.emit('message', 'stale');
        staleContext!.emitter.emit('listening', undefined);
        staleContext!.emitter.emit('exit', 1);
        rejectAttempt1!(new Error('late attempt 1 rejection'));
        await vi.advanceTimersByTimeAsync(0);

        expect(inst.status).toBe('started');
        expect(inst.port).toBe(4321);
        expect(inst.host).toBe('localhost');
        expect(stopCalls).toBe(1);
        expect(inst.messages.get()).not.toContain('stale');
        expect(inst.messages.get()).toEqual(['fresh']);
        expect(externalMessages).toEqual([]);
        expect(externalListening).toBe(0);
        expect(externalExits).toBe(0);
        expect(unhandledRejections).toEqual([]);
      } finally {
        process.off('unhandledRejection', onUnhandledRejection);
        inst.off('message', onMessage);
        inst.off('listening', onListening);
        inst.off('exit', onExit);
      }
    });

    it('ignores stale setStartDiagnostics calls during a subsequent failing attempt', async () => {
      vi.useFakeTimers();
      let attempt = 0;
      let staleContext: Instance.InstanceStartContext | undefined;

      const instance = Instance.define(() => ({
        name: 'stale-diagnostics',
        host: 'localhost',
        port: 3000,
        async start(context) {
          attempt++;
          if (attempt === 1) {
            staleContext = context;
            await new Promise<void>(() => {});
            return;
          }
          staleContext!.setStartDiagnostics({ phase: 'stale' });
          throw new Error('attempt 2 failed');
        },
        async stop() {},
      }));

      const inst = instance(undefined, { timeout: 20 });
      const firstStart = inst.start();
      const firstFailure = expect(firstStart).rejects.toThrow('failed to start in time');
      await vi.advanceTimersByTimeAsync(20);
      await firstFailure;
      expect(inst.status).toBe('idle');

      let caught: Error | undefined;
      try {
        await inst.start();
      } catch (error) {
        caught = error as Error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught?.message).toContain('attempt 2 failed');
      expect(caught?.message).not.toContain('stale');
      expect(caught?.message).not.toContain('failed to start during');
    });

    it('treats stop() and asyncDispose() as idempotent on idle and stopped instances', async () => {
      let startCalls = 0;
      let stopCalls = 0;

      const instance = Instance.define(() => ({
        name: 'idempotent-stop',
        host: 'localhost',
        port: 3000,
        async start({ emitter }) {
          startCalls++;
          emitter.emit('listening', undefined);
        },
        async stop() {
          stopCalls++;
        },
      }));

      const inst = instance();
      expect(inst.status).toBe('idle');

      await inst.stop();
      expect(stopCalls).toBe(0);
      expect(inst.status).toBe('idle');

      await inst[Symbol.asyncDispose]();
      expect(stopCalls).toBe(0);
      expect(inst.status).toBe('idle');

      await inst.restart();
      expect(startCalls).toBe(1);
      expect(stopCalls).toBe(0);
      expect(inst.status).toBe('started');

      await inst.stop();
      expect(stopCalls).toBe(1);
      expect(inst.status).toBe('stopped');

      await inst.stop();
      expect(stopCalls).toBe(1);
      expect(inst.status).toBe('stopped');

      await inst[Symbol.asyncDispose]();
      expect(stopCalls).toBe(1);
      expect(inst.status).toBe('stopped');

      await inst.restart();
      expect(startCalls).toBe(2);
      expect(stopCalls).toBe(1);
      expect(inst.status).toBe('started');
    });

    it('guards late rawStart settlement and timeout from an exited attempt against clobbering a newer attempt', async () => {
      vi.useFakeTimers();
      let attempt = 0;
      let stopCalls = 0;
      let rejectAttempt1: ((reason: Error) => void) | undefined;

      const instance = Instance.define(() => ({
        name: 'exited-before-start-settled',
        host: 'localhost',
        port: 3000,
        async start(context) {
          attempt++;
          if (attempt === 1) {
            context.emitter.emit('listening', undefined);
            context.emitter.emit('exit', 1);
            await new Promise<void>((_resolve, reject) => {
              rejectAttempt1 = reject;
            });
            return;
          }
          context.emitter.emit('message', 'attempt-2');
          context.emitter.emit('listening', undefined);
        },
        async stop() {
          stopCalls++;
        },
      }));

      const inst = instance(undefined, { timeout: 50 });
      const firstStart = inst.start();
      const firstRejection = expect(firstStart).rejects.toThrow('late attempt 1 failure');

      // Allow onExit cleanup from attempt #1 to settle to `stopped`.
      await vi.advanceTimersByTimeAsync(0);
      expect(inst.status).toBe('stopped');
      expect(stopCalls).toBe(1);

      // Start attempt #2 cleanly.
      await inst.start();
      expect(inst.status).toBe('started');
      expect(inst.messages.get()).toEqual(['attempt-2']);

      // Now attempt #1's rawStart rejects late: attempt #2 must remain intact.
      rejectAttempt1!(new Error('late attempt 1 failure'));
      await firstRejection;
      expect(inst.status).toBe('started');
      expect(inst.messages.get()).toEqual(['attempt-2']);
      expect(stopCalls).toBe(1);

      // Now test the timeout path of the same race (attempt #1 never resolves before timeout).
      let attemptB = 0;
      let stopCallsB = 0;
      const instanceB = Instance.define(() => ({
        name: 'exited-then-timed-out',
        host: 'localhost',
        port: 3000,
        async start(context) {
          attemptB++;
          if (attemptB === 1) {
            context.emitter.emit('listening', undefined);
            context.emitter.emit('exit', 1);
            await new Promise<void>(() => {});
            return;
          }
          context.emitter.emit('message', 'attempt-2-live');
          context.emitter.emit('listening', undefined);
        },
        async stop() {
          stopCallsB++;
        },
      }));

      const instB = instanceB(undefined, { timeout: 50 });
      const firstStartB = instB.start();
      const firstTimeoutB = expect(firstStartB).rejects.toThrow('failed to start in time');

      await vi.advanceTimersByTimeAsync(0);
      expect(instB.status).toBe('stopped');
      expect(stopCallsB).toBe(1);

      await instB.start();
      expect(instB.status).toBe('started');
      expect(instB.messages.get()).toEqual(['attempt-2-live']);

      await vi.advanceTimersByTimeAsync(50);
      await firstTimeoutB;

      expect(instB.status).toBe('started');
      expect(instB.messages.get()).toEqual(['attempt-2-live']);
      expect(stopCallsB).toBe(1);
    });

    it('does not stop a newly started attempt when an earlier stop() joiner resumes after cleanup', async () => {
      let attempt = 0;
      let stopCalls = 0;
      let finishCleanup: (() => void) | undefined;

      const instance = Instance.define(() => ({
        name: 'stop-joiner-race',
        host: 'localhost',
        port: 3000,
        async start(context) {
          attempt++;
          context.emitter.emit('listening', undefined);
          if (attempt === 1) {
            context.emitter.emit('exit', 1);
          }
        },
        async stop() {
          stopCalls++;
          if (stopCalls === 1) {
            await new Promise<void>((resolve) => {
              finishCleanup = resolve;
            });
          }
        },
      }));

      const inst = instance();
      await inst.start();
      expect(inst.status).toBe('stopping');
      expect(stopCalls).toBe(1);

      // Caller joins the in-flight cleanup via stop().
      const joinedStop = inst.stop();

      // Finish cleanup, then immediately start attempt #2 on the exact microtask
      // `status` transitions to 'stopped', before `joinedStop` resumes past Promise.race.
      finishCleanup!();
      for (let i = 0; i < 20 && inst.status === 'stopping'; i++) {
        await Promise.resolve();
      }
      expect(inst.status).toBe('stopped');
      const start2Promise = inst.start();

      await Promise.all([joinedStop, start2Promise]);
      expect(inst.status).toBe('started');
      expect(stopCalls).toBe(1);
    });

    it('clears stale restartOperation on teardown so subsequent start/restart are unaffected', async () => {
      vi.useFakeTimers();
      let attempt = 0;
      let stopCalls = 0;
      let rejectRestartStart: ((reason: Error) => void) | undefined;

      const instance = Instance.define(() => ({
        name: 'stale-restart',
        host: 'localhost',
        port: 3000,
        async start(context) {
          attempt++;
          if (attempt === 1) {
            context.emitter.emit('listening', undefined);
            context.emitter.emit('exit', 1);
            await new Promise<void>((_resolve, reject) => {
              rejectRestartStart = reject;
            });
            return;
          }
          context.emitter.emit('listening', undefined);
        },
        async stop() {
          stopCalls++;
        },
      }));

      const inst = instance(undefined, { timeout: 50 });
      const firstRestart = inst.restart();
      const firstRestartRejection = expect(firstRestart).rejects.toThrow('stale restart failure');

      // Wait for onExit teardown from the restart attempt to settle.
      await vi.advanceTimersByTimeAsync(0);
      expect(inst.status).toBe('stopped');
      expect(stopCalls).toBe(1);

      // Subsequent start() must report 'started', not 'restarting'.
      await inst.start();
      expect(inst.status).toBe('started');

      // Subsequent restart() must run independently rather than inheriting the stale rejection.
      const secondRestart = inst.restart();
      rejectRestartStart!(new Error('stale restart failure'));
      await firstRestartRejection;
      await secondRestart;
      expect(inst.status).toBe('started');
      expect(stopCalls).toBe(2);
    });

    it('preserves per-event ordering so listening runs before definition listeners that emit exit', async () => {
      let stopCalls = 0;

      const instance = Instance.define(() => ({
        name: 'listener-order',
        host: 'localhost',
        port: 3000,
        async start({ emitter }) {
          emitter.on('listening', () => {
            emitter.emit('exit', 1);
          });
          await Promise.resolve();
          emitter.emit('listening', undefined);
          await Promise.resolve();
        },
        async stop() {
          stopCalls++;
        },
      }));

      const inst = instance();
      await inst.start();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(stopCalls).toBe(1);
      expect(inst.status).toBe('stopped');
    });
  });

  describe('events', () => {
    it('emits message events', async () => {
      const messages: string[] = [];

      const instance = Instance.define(() => ({
        name: 'eventer',
        host: 'localhost',
        port: 3000,
        async start({ emitter }) {
          emitter.emit('message', 'hello');
          emitter.emit('message', 'world');
          emitter.emit('listening', undefined);
        },
        async stop() {},
      }));

      const inst = instance();
      inst.on('message', msg => messages.push(msg));
      await inst.start();

      expect(messages).toEqual(['hello', 'world']);
    });
  });

  describe('messages', () => {
    it('buffers messages', async () => {
      const instance = Instance.define(() => ({
        name: 'buffered',
        host: 'localhost',
        port: 3000,
        async start({ emitter }) {
          for (let i = 0; i < 5; i++) {
            emitter.emit('message', `msg-${i}`);
          }
          emitter.emit('listening', undefined);
        },
        async stop() {},
      }));

      const inst = instance();
      await inst.start();

      expect(inst.messages.get()).toEqual(['msg-0', 'msg-1', 'msg-2', 'msg-3', 'msg-4']);
    });

    it('respects messageBuffer limit', async () => {
      const instance = Instance.define(() => ({
        name: 'limited',
        host: 'localhost',
        port: 3000,
        async start({ emitter }) {
          for (let i = 0; i < 10; i++) {
            emitter.emit('message', `msg-${i}`);
          }
          emitter.emit('listening', undefined);
        },
        async stop() {},
      }));

      const inst = instance(undefined, { messageBuffer: 3 });
      await inst.start();

      expect(inst.messages.get()).toEqual(['msg-7', 'msg-8', 'msg-9']);
    });

    it('returns a snapshot, not the live buffer', async () => {
      const instance = Instance.define(() => ({
        name: 'snapshot',
        host: 'localhost',
        port: 3000,
        async start({ emitter }) {
          emitter.emit('message', 'one');
          emitter.emit('listening', undefined);
        },
        async stop() {},
      }));

      const inst = instance();
      await inst.start();

      const snapshot = inst.messages.get();
      snapshot.push('mutated');

      expect(inst.messages.get()).toEqual(['one']);
    });

    it('clears messages on stop', async () => {
      const instance = Instance.define(() => ({
        name: 'clearable',
        host: 'localhost',
        port: 3000,
        async start({ emitter }) {
          emitter.emit('message', 'test');
          emitter.emit('listening', undefined);
        },
        async stop() {},
      }));

      const inst = instance();
      await inst.start();
      expect(inst.messages.get().length).toBe(1);

      await inst.stop();
      expect(inst.messages.get()).toEqual([]);
    });
  });

  describe('timeout', () => {
    it('rejects start if timeout exceeded', async () => {
      const instance = Instance.define(() => ({
        name: 'slow',
        host: 'localhost',
        port: 3000,
        async start() {
          // Never resolves
          await new Promise(() => {});
        },
        async stop() {},
      }));

      const inst = instance(undefined, { timeout: 100 });
      await expect(inst.start()).rejects.toThrow('failed to start in time');
    });

    it('includes the active phase, logical command, and output tail', async () => {
      vi.useFakeTimers();
      const instance = Instance.define(() => ({
        name: 'diagnostic-timeout',
        host: 'localhost',
        port: 3000,
        async start({ emitter, setStartDiagnostics }) {
          setStartDiagnostics({
            phase: 'readiness check',
            command: 'chaind start --home /chain',
          });
          for (let index = 0; index < 60; index++) {
            emitter.emit('message', `line-${index}\n`);
          }
          await new Promise(() => {});
        },
        async stop() {},
      }));

      const inst = instance(undefined, { messageBuffer: 1, timeout: 100 });
      const startOperation = inst.start();
      const startFailure = expect(startOperation).rejects.toThrow(
        /failed to start in time during readiness check[\s\S]*command: chaind start --home \/chain[\s\S]*last 50 lines:[\s\S]*line-10[\s\S]*line-59/,
      );
      await vi.advanceTimersByTimeAsync(100);

      await startFailure;
      expect(inst.messages.get()).toEqual([]);
    });

    it('enriches a non-timeout startup failure before clearing messages', async () => {
      const instance = Instance.define(() => ({
        name: 'diagnostic-failure',
        host: 'localhost',
        port: 3000,
        async start({ emitter, setStartDiagnostics }) {
          setStartDiagnostics({ phase: 'init', command: 'chaind init validator' });
          emitter.emit('message', 'panic: invalid genesis\n');
          throw new Error('exit code 1');
        },
        async stop() {},
      }));

      const inst = instance();
      await expect(inst.start()).rejects.toThrow(
        /failed to start during init[\s\S]*command: chaind init validator[\s\S]*details:\nexit code 1[\s\S]*last 50 lines:\npanic: invalid genesis/,
      );
      expect(inst.messages.get()).toEqual([]);
    });
  });

  describe('async disposal', () => {
    it('stops the instance', async () => {
      const { instance } = fakeInstance({ startDelay: 10, stopDelay: 10 });
      const inst = instance();
      await inst.start();

      await inst[Symbol.asyncDispose]();

      expect(inst.status).toBe('stopped');
    });
  });
});

describe('createProcess', () => {
  it('passes the supplied environment to the managed child process', async () => {
    const proc = createProcess('environment-handoff');
    const emitter = mitt<EventTypes>();
    let stdout = '';
    const exited = new Promise<void>(resolve => {
      emitter.on('stdout', message => { stdout += message; });
      emitter.on('exit', () => { resolve(); });
    });

    await proc.start(
      process.execPath,
      ['-e', 'process.stdout.write(process.env.STARSKIFF_PROCESS_ENV_TEST ?? "missing")'],
      {
        emitter,
        environment: {
          ...process.env,
          STARSKIFF_PROCESS_ENV_TEST: 'forwarded',
        },
        resolver({ resolve }) { resolve(); },
      },
    );
    await exited;

    expect(stdout).toBe('forwarded');
  });

  it('rejects with a clear error when the binary is missing, instead of hanging', async () => {
    const proc = createProcess('missing-binary');
    const emitter = mitt<EventTypes>();

    await expect(
      proc.start('definitely-not-a-real-binary-xyz', [], {
        emitter,
        resolver() {},
      }),
    ).rejects.toThrow(/Failed to start "missing-binary"/);
  });

  it('escalates to SIGKILL when the child ignores SIGTERM', async () => {
    const proc = createProcess('sigterm-ignoring', { killGracePeriod: 50 });
    const emitter = mitt<EventTypes>();

    await proc.start('bash', ['-c', 'trap "" TERM; sleep 30'], {
      emitter,
      resolver({ resolve }) { resolve(); },
    });

    const start = Date.now();
    await proc.stop();
    const elapsed = Date.now() - start;

    // Should escalate past the ignored SIGTERM well before sleep(30) would exit naturally.
    expect(elapsed).toBeLessThan(2000);
  });

  it('clears the grace-period timer once stop() resolves normally', async () => {
    const proc = createProcess('normal-stop', { killGracePeriod: 5_000 });
    const emitter = mitt<EventTypes>();

    await proc.start('bash', ['-c', 'sleep 30'], {
      emitter,
      resolver({ resolve }) { resolve(); },
    });

    // Fake timers so the grace-period setTimeout is trackable without waiting
    // 5s in real time; the child's real 'close' event still fires immediately
    // and isn't affected by mocking JS timers.
    vi.useFakeTimers();
    try {
      await proc.stop();
      // A leaked timer (never cleared on the fast path) would still be armed here.
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('resolves stop() immediately after a child terminates via signal', async () => {
    const proc = createProcess('signal-terminated', { killGracePeriod: 50 });
    const emitter = mitt<EventTypes>();
    const exited = new Promise<void>((resolve) => {
      emitter.on('exit', () => resolve());
    });

    await proc.start(
      process.execPath,
      ['-e', 'setTimeout(() => process.kill(process.pid, "SIGTERM"), 10)'],
      {
        emitter,
        resolver({ resolve }) { resolve(); },
      },
    );
    await exited;

    const start = Date.now();
    await proc.stop();
    expect(Date.now() - start).toBeLessThan(500);
  });

  it('still escalates to SIGKILL after an AbortError on a SIGTERM-ignoring child', async () => {
    const proc = createProcess('abort-sigterm-ignoring', { killGracePeriod: 50 });
    const emitter = mitt<EventTypes>();
    const controller = new AbortController();
    let childPid: number | undefined;

    const startOp = proc.start('bash', ['-c', 'trap "" TERM; sleep 30'], {
      emitter,
      signal: controller.signal,
      resolver({ process: child }) {
        childPid = child.process?.pid;
      },
    });
    // Suppress unhandled rejection when abort triggers the child error event.
    startOp.catch(() => {});

    // Wait briefly so bash installs its SIGTERM trap.
    await new Promise((resolve) => setTimeout(resolve, 100));
    controller.abort(new Error('start timed out'));

    await proc.stop();
    expect(childPid).toBeTypeOf('number');
    // Process must actually be dead after stop() returns.
    expect(() => process.kill(childPid!, 0)).toThrow();
  });

  it('strips ANSI and VT control sequences from stdout and stderr', async () => {
    const proc = createProcess('ansi-strip');
    const emitter = mitt<EventTypes>();
    let out = '', err = '';
    const exited = new Promise<void>((r) => emitter.on('exit', () => r()));
    emitter.on('stdout', (m) => { out += m; });
    emitter.on('stderr', (m) => { err += m; });

    await proc.start(
      process.execPath,
      ['-e', 'process.stdout.write("\\u001b[32mok\\u001b[0m"); process.stderr.write("\\u001b[31merr\\u001b[0m");'],
      { emitter, resolver({ resolve }) { resolve(); } },
    );
    await exited;
    expect([out, err]).toEqual(['ok', 'err']);
  });

  it('resolves stop() on child exit even when a grandchild inherits stdio pipes', async () => {
    const proc = createProcess('grandchild-stdio', { killGracePeriod: 200 });
    const emitter = mitt<EventTypes>();
    let gcPid: number | undefined;

    await proc.start(
      process.execPath,
      ['-e', `const gc = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { detached: true, stdio: ['ignore', process.stdout, process.stderr] }); process.stdout.write('PID=' + gc.pid + '\\n'); gc.unref(); setInterval(() => {}, 1000);`],
      {
        emitter,
        resolver({ resolve }) {
          const onOut = (m: string) => {
            const match = m.match(/PID=(\d+)/);
            if (match) { gcPid = Number(match[1]); emitter.off('stdout', onOut); resolve(); }
          };
          emitter.on('stdout', onOut);
        },
      },
    );

    try {
      const start = Date.now();
      await proc.stop();
      expect(Date.now() - start).toBeLessThan(1500);
    } finally {
      if (gcPid) { try { process.kill(gcPid, 'SIGKILL'); } catch {} }
    }
  });
});
