import { TestBed } from '@angular/core/testing';
import { AgentRunStore } from './agent-run.store';
import { NotesStore } from './notes.store';
import { ActivityStore, ActivityInput } from './activity.store';
import { AgentConfig, AgentConfigRepository } from '../domain/ports/agent-config.repository';
import {
  AgentDetectResult,
  AgentFile,
  AgentRunnerPort,
  AgentRunRequest,
  AgentRunResult,
} from '../domain/ports/agent-runner.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { AGENT_RUNNER } from '../infrastructure/desktop/agent-runner.token';
import { ProjectNote } from '../domain/entities/project-note.model';

const CONFIG: AgentConfig = { workingDir: '/repo', cli: 'claude' };

const OK_OUTPUT = [
  'Working…',
  'Created src/export/button.ts',
  'Modified src/export/button.css',
  '## Summary',
  'Added the export button.',
  '',
  '## Blockers',
  '',
].join('\n');

/** Runner fake: scripted results, deferred runs for the cancel path. */
class FakeRunner extends AgentRunnerPort {
  detectResult: AgentDetectResult = { installed: true, version: '1.2.3' };
  result: AgentRunResult = {
    ok: true,
    durationMs: 65_000,
    output: OK_OUTPUT,
  };
  /** When true, `run` only resolves once `finish()`/`cancel()` releases it. */
  deferred = false;
  private readonly pending = new Map<string, (result: AgentRunResult) => void>();
  private readonly listeners = new Map<string, (line: string) => void>();
  readonly runCalls: AgentRunRequest[] = [];
  readonly cancelled: string[] = [];
  readonly files = new Map<string, AgentFile>();
  pickDirectoryResult: string | null = '/repo';

  async detect(): Promise<AgentDetectResult> {
    return this.detectResult;
  }

  async run(request: AgentRunRequest): Promise<AgentRunResult> {
    this.runCalls.push(request);
    if (!this.deferred) {
      return this.result;
    }
    return new Promise((resolve) => {
      this.pending.set(request.runId, resolve);
    });
  }

  /** HU-023: resolves one specific in-flight run. */
  finish(runId: string, result: AgentRunResult = this.result): void {
    const resolve = this.pending.get(runId);
    this.pending.delete(runId);
    resolve?.(result);
  }

  /** HU-023: simulates one streamed stdout line for a run. */
  emit(runId: string, line: string): void {
    this.listeners.get(runId)?.(line);
  }

  override onOutput(runId: string, onLine: (line: string) => void): () => void {
    this.listeners.set(runId, onLine);
    return () => this.listeners.delete(runId);
  }

  async cancel(runId: string): Promise<void> {
    this.cancelled.push(runId);
    const resolve = this.pending.get(runId);
    this.pending.delete(runId);
    resolve?.({
      ok: false,
      durationMs: 10,
      output: '',
      cancelled: true,
      error: 'cancelled',
    });
  }

  async readFile(_workingDir: string, relativePath: string): Promise<AgentFile | null> {
    return this.files.get(relativePath) ?? null;
  }

  async pickDirectory(): Promise<string | null> {
    return this.pickDirectoryResult;
  }
}

class FakeConfigRepository extends AgentConfigRepository {
  stored: AgentConfig | null = CONFIG;

  async get(): Promise<AgentConfig | null> {
    return this.stored;
  }

  async save(_projectId: string, config: AgentConfig): Promise<void> {
    this.stored = config;
  }
}

class FakeNotesStore {
  readonly created: Array<{
    projectId: string;
    title: string;
    body: string;
    file: File | null;
  }> = [];
  private counter = 0;

  async create(
    projectId: string,
    draft: { kind: string; title: string; body: string; attachment: unknown },
    file: File | null,
  ): Promise<ProjectNote | null> {
    if (draft.title.includes('FAIL')) {
      return null;
    }
    this.created.push({ projectId, title: draft.title, body: draft.body, file });
    this.counter += 1;
    return {
      id: `note-${this.counter}`,
      projectId,
      kind: 'text',
      title: draft.title,
      body: draft.body,
      attachment: null,
      createdAt: '2026-12-04T00:00:00.000Z',
    };
  }
}

class FakeActivityStore {
  readonly recorded: ActivityInput[] = [];

  record(entry: ActivityInput): void {
    this.recorded.push(entry);
  }
}

describe('AgentRunStore', () => {
  let runner: FakeRunner;
  let notes: FakeNotesStore;
  let activity: FakeActivityStore;
  let store: AgentRunStore;

  beforeEach(() => {
    runner = new FakeRunner();
    notes = new FakeNotesStore();
    activity = new FakeActivityStore();
    TestBed.configureTestingModule({
      providers: [
        { provide: AGENT_RUNNER, useValue: runner },
        { provide: AgentConfigRepository, useValue: new FakeConfigRepository() },
        { provide: NotesStore, useValue: notes },
        { provide: ActivityStore, useValue: activity },
        { provide: IdGenerator, useValue: { next: () => `id-${Math.random()}` } },
      ],
    });
    store = TestBed.inject(AgentRunStore);
  });

  it('starts idle and reports availability from the runner token', () => {
    expect(store.phase()).toBe('idle');
    expect(store.available()).toBe(true);
  });

  it('reports the desktop-only state when the runner token is null', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AGENT_RUNNER, useValue: null },
        { provide: AgentConfigRepository, useValue: new FakeConfigRepository() },
        { provide: NotesStore, useValue: notes },
        { provide: ActivityStore, useValue: activity },
        { provide: IdGenerator, useValue: { next: () => 'id' } },
      ],
    });
    const webStore = TestBed.inject(AgentRunStore);

    expect(webStore.available()).toBe(false);
  });

  it('round-trips the project config through the repository', async () => {
    expect(await store.configFor('p1')).toEqual(CONFIG);
    await store.saveConfig('p1', { workingDir: '/other', cli: 'opencode' });
    expect(await store.configFor('p1')).toEqual({ workingDir: '/other', cli: 'opencode' });
  });

  it('runs successfully and parses the output (done)', async () => {
    await store.launch({ config: CONFIG, prompt: 'do it' });

    expect(store.phase()).toBe('done');
    expect(store.outcome()?.parsed.summary).toBe('Added the export button.');
    expect(store.outcome()?.parsed.filesTouched).toContain('src/export/button.ts');
    expect(runner.runCalls[0]).toMatchObject({ cli: 'claude', prompt: 'do it', workingDir: '/repo' });
    expect(store.error()).toBeNull();
  });

  it('passes the caller timeout override to the runner', async () => {
    await store.launch({ config: CONFIG, prompt: 'p', timeoutMs: 1_000 });

    expect(runner.runCalls[0].timeoutMs).toBe(1_000);
  });

  it('rejects configs without a working directory (preparing validation)', async () => {
    await store.launch({ config: { workingDir: '   ', cli: 'claude' }, prompt: 'p' });

    expect(store.phase()).toBe('error');
    expect(store.error()).toContain('working directory');
    expect(runner.runCalls).toHaveLength(0);
  });

  it('lands in error (timeout) when the runner reports a timeout', async () => {
    runner.result = { ok: false, durationMs: 900_000, output: '', error: 'timeout' };

    await store.launch({ config: CONFIG, prompt: 'p' });

    expect(store.phase()).toBe('error');
    expect(store.error()).toBe('timeout');
  });

  it('forwards cancel to the active run and ends cancelled', async () => {
    runner.deferred = true;

    const launch = store.launch({ config: CONFIG, prompt: 'p' });
    await store.cancel();
    await launch;

    expect(store.phase()).toBe('cancelled');
    expect(runner.cancelled).toHaveLength(1);
    expect(store.outcome()?.raw.cancelled).toBe(true);
  });

  it('detect reports the CLI probe result', async () => {
    const detection = await store.detect('claude');

    expect(detection).toEqual({ installed: true, version: '1.2.3' });
  });

  it('detect explains the missing desktop shell on web', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AGENT_RUNNER, useValue: null },
        { provide: AgentConfigRepository, useValue: new FakeConfigRepository() },
        { provide: NotesStore, useValue: notes },
        { provide: ActivityStore, useValue: activity },
        { provide: IdGenerator, useValue: { next: () => 'id' } },
      ],
    });
    const webStore = TestBed.inject(AgentRunStore);

    expect(await webStore.detect('claude')).toEqual({
      installed: false,
      version: null,
      error: 'Desktop-only feature.',
    });
  });

  describe('HU-023 background runs (registry)', () => {
    const toolLine = (name: string, input: Record<string, unknown>): string =>
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', name, input }] },
      });

    it('exposes a run as soon as it starts, before it finishes', async () => {
      runner.deferred = true;

      const started = store.start({
        config: CONFIG,
        prompt: 'p',
        target: { projectId: 'p1', projectTitle: 'Proj', subject: 'Task A' },
      });

      expect(started.id).not.toBeNull();
      expect(store.run(started.id!)?.phase).toBe('running');
      expect(store.run(started.id!)?.target.subject).toBe('Task A');
      expect(store.activeRunCount()).toBe(1);
      runner.finish(runner.runCalls[0].runId);
      await started.done;
    });

    it('runs two agents at the same time and stops only the targeted one', async () => {
      runner.deferred = true;
      const first = store.start({ config: CONFIG, prompt: 'a' });
      const second = store.start({ config: CONFIG, prompt: 'b' });

      expect(store.activeRunCount()).toBe(2);
      const [firstCall, secondCall] = runner.runCalls;
      runner.emit(firstCall.runId, toolLine('Edit', { file_path: '/repo/src/a.ts' }));
      runner.emit(secondCall.runId, toolLine('Bash', { command: 'npm test' }));

      expect(store.run(first.id!)?.activity.at(-1)?.label).toBe('Editing src/a.ts');
      expect(store.run(second.id!)?.activity.at(-1)?.label).toBe('Running npm test');

      await store.cancel(second.id!);
      await second.done;

      expect(store.run(second.id!)?.phase).toBe('cancelled');
      expect(store.run(first.id!)?.phase).toBe('running');
      expect(runner.cancelled).toHaveLength(1);

      runner.finish(firstCall.runId);
      await first.done;
      expect(store.run(first.id!)?.phase).toBe('done');
      expect(store.activeRunCount()).toBe(0);
      expect(store.reviewRunCount()).toBe(1);
    });

    it('keeps each run outcome separate (focused run drives the legacy API)', async () => {
      runner.deferred = true;
      const first = store.start({ config: CONFIG, prompt: 'a' });
      const second = store.start({ config: CONFIG, prompt: 'b' });

      const [firstCall, secondCall] = runner.runCalls;
      runner.finish(firstCall.runId, {
        ok: true,
        durationMs: 5,
        output: '## Summary\nFirst',
      });
      runner.finish(secondCall.runId, {
        ok: true,
        durationMs: 5,
        output: '## Summary\nSecond',
      });
      await first.done;
      await second.done;

      expect(store.focusedId()).toBe(second.id);
      expect(store.outcome()?.parsed.summary).toBe('Second');
      expect(store.run(first.id!)?.outcome?.parsed.summary).toBe('First');

      store.focus(first.id!);
      expect(store.outcome()?.parsed.summary).toBe('First');
    });

    it('dismisses a finished run but refuses to drop an active one', async () => {
      runner.deferred = true;
      const active = store.start({ config: CONFIG, prompt: 'a' });
      store.dismiss(active.id!);
      expect(store.run(active.id!)).not.toBeNull();

      runner.finish(runner.runCalls[0].runId);
      await active.done;
      store.dismiss(active.id!);
      expect(store.run(active.id!)).toBeNull();
      expect(store.phase()).toBe('idle');
    });
  });

  describe('importRun (close-out flow)', () => {
    beforeEach(async () => {
      await store.launch({ config: CONFIG, prompt: 'p' });
    });

    it('creates the summary note with the first deliverable attached', async () => {
      runner.files.set('src/export/button.ts', {
        fileName: 'button.ts',
        size: 10,
        data: new Uint8Array([1, 2, 3]),
      });

      const parsed = await store.importRun(
        { projectId: 'p1', subject: 'Add export button', subtask: false },
        { workingDir: '/repo' },
      );

      expect(parsed?.summary).toBe('Added the export button.');
      expect(notes.created).toHaveLength(1);
      const note = notes.created[0];
      expect(note.projectId).toBe('p1');
      expect(note.title).toBe('Agent summary — Add export button');
      expect(note.body).toContain('Added the export button.');
      expect(note.body).toContain('src/export/button.css');
      expect(note.file?.name).toBe('button.ts');
    });

    it('falls back to a text note when no deliverable is readable', async () => {
      await store.importRun(
        { projectId: 'p1', subject: 'T', subtask: false },
        { workingDir: '/repo' },
      );

      expect(notes.created[0].file).toBeNull();
    });

    it('records exactly ONE activity entry with duration, files and result', async () => {
      await store.importRun(
        { projectId: 'p1', subject: 'Add export button', subtask: true },
        { workingDir: '/repo' },
      );

      expect(activity.recorded).toHaveLength(1);
      const entry = activity.recorded[0];
      expect(entry.type).toBe('subtask.agent-run');
      expect(entry.subject).toBe('Add export button');
      const details = Object.fromEntries(entry.details.map((d) => [d.label, d.to]));
      expect(details['Duration']).toBe('65s');
      expect(details['Files']).toBe('2');
      expect(details['Result']).toBe('ok');
    });

    it('returns null and records nothing when the note cannot be created', async () => {
      const parsed = await store.importRun(
        { projectId: 'p1', subject: 'FAIL', subtask: false },
        { workingDir: '/repo' },
      );

      expect(parsed).toBeNull();
      expect(activity.recorded).toHaveLength(0);
    });

    it('does nothing without a finished run', async () => {
      store.reset();

      expect(
        await store.importRun(
          { projectId: 'p1', subject: 'T', subtask: false },
          { workingDir: '/repo' },
        ),
      ).toBeNull();
      expect(notes.created).toHaveLength(0);
    });
  });
});
