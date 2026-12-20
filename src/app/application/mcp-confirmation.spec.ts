import { DeletionConfirmationStore } from '../../../electron/mcp-confirmation';

describe('DeletionConfirmationStore', () => {
  it('mints a token and accepts it once for the same tool and arguments', () => {
    const store = new DeletionConfirmationStore(() => 1_000);
    const ticket = store.create('delete-task', { taskId: 't1' }, 'Delete task t1');

    expect(ticket.token).toBeTruthy();
    expect(ticket.expiresInSeconds).toBe(120);
    expect(store.consume(ticket.token, 'delete-task', { taskId: 't1' })).toEqual({ ok: true });
  });

  it('rejects a token used a second time (single use)', () => {
    const store = new DeletionConfirmationStore(() => 1_000);
    const { token } = store.create('delete-task', { taskId: 't1' }, 'Delete task t1');

    expect(store.consume(token, 'delete-task', { taskId: 't1' }).ok).toBe(true);
    const again = store.consume(token, 'delete-task', { taskId: 't1' });
    expect(again.ok).toBe(false);
  });

  it('rejects a token minted for a different tool or different arguments', () => {
    const store = new DeletionConfirmationStore(() => 1_000);
    const { token } = store.create('delete-task', { taskId: 't1' }, 'Delete task t1');

    expect(store.consume(token, 'delete-project', { projectId: 'p1' }).ok).toBe(false);

    const second = store.create('delete-task', { taskId: 't1' }, 'Delete task t1');
    expect(store.consume(second.token, 'delete-task', { taskId: 't2' }).ok).toBe(false);
  });

  it('expires tokens after the TTL', () => {
    let now = 1_000;
    const store = new DeletionConfirmationStore(() => now);
    const { token } = store.create('delete-task', { taskId: 't1' }, 'Delete task t1');

    now += 120_001;
    const expired = store.consume(token, 'delete-task', { taskId: 't1' });
    expect(expired.ok).toBe(false);
    if (!expired.ok) {
      expect(expired.reason).toContain('expired');
    }
  });

  it('ignores argument order when matching', () => {
    const store = new DeletionConfirmationStore(() => 1_000);
    const { token } = store.create(
      'delete-project',
      { projectId: 'p1', extra: 'x' },
      'Delete project p1',
    );

    expect(store.consume(token, 'delete-project', { extra: 'x', projectId: 'p1' }).ok).toBe(true);
  });
});
