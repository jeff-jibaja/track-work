import { TestBed } from '@angular/core/testing';
import { LocalStorageAgentConfigRepository } from './local-storage-agent-config.repository';

describe('LocalStorageAgentConfigRepository', () => {
  let repository: LocalStorageAgentConfigRepository;

  beforeEach(() => {
    localStorage.removeItem('track-work-agent-configs');
    TestBed.configureTestingModule({});
    repository = TestBed.inject(LocalStorageAgentConfigRepository);
  });

  it('returns null when nothing was saved', async () => {
    expect(await repository.get('p1')).toBeNull();
  });

  it('round-trips a config per project', async () => {
    await repository.save('p1', { workingDir: '/repo/a', cli: 'claude', autoApprove: true });
    await repository.save('p2', { workingDir: '/repo/b', cli: 'opencode' });

    expect(await repository.get('p1')).toEqual({ workingDir: '/repo/a', cli: 'claude', autoApprove: true });
    // Missing autoApprove defaults to true (a read-only executor is useless).
    expect(await repository.get('p2')).toEqual({ workingDir: '/repo/b', cli: 'opencode', autoApprove: true });
  });

  it('rejects corrupted stored entries', async () => {
    localStorage.setItem('track-work-agent-configs', '{"p1":{"cli":"claude"}}');

    expect(await repository.get('p1')).toBeNull();
  });

  it('ignores corrupted JSON payloads', async () => {
    localStorage.setItem('track-work-agent-configs', 'not json{');

    expect(await repository.get('p1')).toBeNull();
  });

  it('overwrites a previous config for the same project', async () => {
    await repository.save('p1', { workingDir: '/old', cli: 'claude' });
    await repository.save('p1', { workingDir: '/new', cli: 'opencode', autoApprove: true });

    expect(await repository.get('p1')).toEqual({ workingDir: '/new', cli: 'opencode', autoApprove: true });
  });
});
