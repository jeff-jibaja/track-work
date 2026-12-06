import {
  createProject,
  isValidDateRange,
  isValidMeasurement,
  isValidSubprojectWindow,
  Project,
  projectUnit,
  toMeasurement,
} from './project.model';

const parent: Project = {
  id: 'parent',
  title: 'Parent',
  description: '',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  parentId: null,
  measurement: 'points',
  createdAt: '2026-11-17T10:00:00.000Z',
};

describe('isValidSubprojectWindow', () => {
  const draft = (startDate: string, endDate: string | null) => ({
    title: 'Sprint',
    description: '',
    startDate,
    endDate,
  });

  it('accepts a timebox inside the parent window', () => {
    expect(isValidSubprojectWindow(parent, draft('2026-02-01', '2026-03-01'))).toBe(true);
  });

  it('accepts a window that touches the parent bounds', () => {
    expect(isValidSubprojectWindow(parent, draft('2026-01-01', '2026-12-31'))).toBe(true);
  });

  it('requires both dates', () => {
    expect(isValidSubprojectWindow(parent, draft('2026-02-01', null))).toBe(false);
    expect(isValidSubprojectWindow(parent, draft('', '2026-03-01'))).toBe(false);
  });

  it('rejects an end date before the start date', () => {
    expect(isValidSubprojectWindow(parent, draft('2026-03-01', '2026-02-01'))).toBe(false);
  });

  it('rejects dates outside the parent window', () => {
    expect(isValidSubprojectWindow(parent, draft('2025-12-01', '2026-03-01'))).toBe(false);
    expect(isValidSubprojectWindow(parent, draft('2026-02-01', '2027-01-01'))).toBe(false);
  });

  it('allows a subproject that ends any time when the parent is open ended', () => {
    const openParent: Project = { ...parent, endDate: null };
    expect(isValidSubprojectWindow(openParent, draft('2026-02-01', '2030-01-01'))).toBe(true);
  });

  it('keeps the root rules: optional end date', () => {
    expect(isValidDateRange('2026-01-01', null)).toBe(true);
    expect(isValidDateRange('2026-01-01', '2025-01-01')).toBe(false);
  });
});

describe('measurement helpers (HU-021)', () => {
  const draft = {
    title: 'Sprint',
    description: '',
    startDate: '2026-01-01',
    endDate: null,
  };

  it('validates measurement values', () => {
    expect(isValidMeasurement('points')).toBe(true);
    expect(isValidMeasurement('hours')).toBe(true);
    expect(isValidMeasurement('days')).toBe(false);
    expect(isValidMeasurement(undefined)).toBe(false);
  });

  it('falls back to points for unknown values', () => {
    expect(toMeasurement('hours')).toBe('hours');
    expect(toMeasurement('days')).toBe('points');
    expect(toMeasurement(undefined)).toBe('points');
  });

  it('maps the measurement to its short unit label', () => {
    expect(projectUnit({ ...parent, measurement: 'points' })).toBe('pts');
    expect(projectUnit({ ...parent, measurement: 'hours' })).toBe('h');
  });

  it('creates projects in points when the draft has no measurement', () => {
    const project = createProject('p1', draft, '2026-11-17T10:00:00.000Z');
    expect(project.measurement).toBe('points');
  });

  it('carries the measurement of the draft', () => {
    const project = createProject(
      'p1',
      { ...draft, measurement: 'hours' },
      '2026-11-17T10:00:00.000Z',
    );
    expect(project.measurement).toBe('hours');
  });

  it('applies a measurement change without touching any other field', () => {
    const project = createProject('p1', draft, '2026-11-17T10:00:00.000Z');
    const updated = createProject(
      'p1',
      { ...draft, measurement: 'hours' },
      '2026-11-17T10:00:00.000Z',
    );

    // HU-021: switching units never converts the stored numbers.
    expect(updated).toEqual({ ...project, measurement: 'hours' });
  });
});
