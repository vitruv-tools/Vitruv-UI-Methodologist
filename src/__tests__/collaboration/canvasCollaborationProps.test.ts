import { canvasCollaborationProps, sharedPublishStatus, sharedRuleSets, shownLoadState, umlPanelCollaboration } from '../../collaboration/canvasCollaborationProps';

const sync = { pushLocalChanges: vi.fn() } as never;
const state = (overrides: object) => ({ enabled: true, connection: null, sync, holding: false, unavailable: false, ...overrides }) as never;
const save = vi.fn();

describe('canvasCollaborationProps', () => {
  it('without collaboration, leaves the canvas as it was', () => {
    expect(canvasCollaborationProps(state({ enabled: false, sync: null }), false, save)).toEqual({
      readOnly: false, collaboration: undefined, disableUndo: false, onSaveChanges: save,
    });
  });

  it('with collaboration, gives the canvas the shared project and takes away saving and undo', () => {
    expect(canvasCollaborationProps(state({}), false, save)).toEqual({
      readOnly: false, collaboration: sync, disableUndo: true, onSaveChanges: undefined,
    });
  });

  it('makes the canvas read-only for a viewer, or when the project can not be joined', () => {
    expect(canvasCollaborationProps(state({}), true, save).readOnly).toBe(true);
    expect(canvasCollaborationProps(state({ sync: null, unavailable: true }), false, save).readOnly).toBe(true);
  });
});

describe('shownLoadState', () => {
  const ready = { status: 'ready' } as never;

  it('shows the project as loading until the canvas shows the shared project too', () => {
    expect(shownLoadState(state({ holding: true }), ready)).toEqual({ status: 'hydrating' });
  });

  it('leaves the load state alone otherwise, e.g. while the project itself is loading', () => {
    const loading = { status: 'loading' } as never;

    expect(shownLoadState(state({ holding: false }), ready)).toBe(ready);
    expect(shownLoadState(state({ holding: true }), loading)).toBe(loading);
  });
});

describe('sharedPublishStatus', () => {
  const publish = { running: true, startedBy: 'Ada Lovelace', latestVersion: 3 };

  it('gives the shared publish status while connected', () => {
    expect(sharedPublishStatus(state({ connection: { synced: true, publish } }))).toBe(publish);
  });

  it('gives none without a connection, or while it is not synced', () => {
    expect(sharedPublishStatus(state({ connection: null }))).toBeNull();
    expect(sharedPublishStatus(state({ connection: { synced: false, publish } }))).toBeNull();
  });
});

describe('sharedRuleSets', () => {
  it('gives whether the connection is synced and the revision of the rule sets', () => {
    expect(sharedRuleSets(state({ connection: { synced: true, ruleSetsRevision: 2 } }))).toEqual({ synced: true, revision: 2 });
    expect(sharedRuleSets(state({ connection: { synced: false, ruleSetsRevision: null } }))).toEqual({ synced: false, revision: null });
  });

  it('gives none without a connection', () => {
    expect(sharedRuleSets(state({ connection: null }))).toBeNull();
  });
});

describe('umlPanelCollaboration', () => {
  const project = {} as never;

  it('without collaboration, leaves the UML panels as they were', () => {
    expect(umlPanelCollaboration(state({ enabled: false, project: null }), false)).toBeUndefined();
  });

  it('gives the UML panels the shared document, writable as far as the canvas is', () => {
    expect(umlPanelCollaboration(state({ project }), false)).toEqual({ project, writable: true });
    expect(umlPanelCollaboration(state({ project }), true)).toEqual({ project, writable: false });
  });

  it('gives them no document while the canvas does not show the shared project', () => {
    expect(umlPanelCollaboration(state({ project: null, holding: true }), false)).toEqual({ project: null, writable: false });
    expect(umlPanelCollaboration(state({ project: null, unavailable: true }), false)).toEqual({ project: null, writable: false });
  });
});
