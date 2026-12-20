/** Side of the highlighted control the tip card sits on. */
export type TourPlacement = 'right' | 'left' | 'bottom' | 'top';

export interface TourStep {
  id: string;
  /** CSS selectors for the control to highlight. The first visible match wins. */
  targets: string[];
  title: string;
  body: string;
  placement: TourPlacement;
  /** Show the tip in the middle of the screen when no target is on screen, instead of skipping the step. */
  centerWhenMissing?: boolean;
  /** Move on to the next step when the user clicks the highlighted control. */
  advanceOnTargetClick?: boolean;
  /**
   * Point at the newest match, e.g. the model added last, and pan the canvas to it when it is
   * not fully on screen. Targets must be canvas nodes for the panning to work.
   */
  revealTarget?: boolean;
}

/** What a step says. Keep each body to one or two short sentences. */
interface TourCopy {
  title: string;
  body: string;
}

/** Selector for an element marked with `data-tour="<id>"`. */
export const tourTarget = (id: string): string => `[data-tour="${id}"]`;

/** Bumping the version shows the tour again to everyone, e.g. after the canvas layout changes. */
export const PROJECT_TOUR_STORAGE_KEY = 'vitruv.tour.projectIntro.v1';

/** A step that points at the control marked with `data-tour="<control>"`. */
function controlStep(
  control: string,
  placement: TourPlacement,
  copy: TourCopy,
  options: Partial<TourStep> = {},
): TourStep {
  return { id: control, targets: [tourTarget(control)], placement, ...copy, ...options };
}

/** A step that points at the model added last, or at the middle of the window without models. */
function modelStep(copy: TourCopy): TourStep {
  return {
    id: 'models',
    targets: ['.react-flow__node-ecoreFile'],
    placement: 'right',
    ...copy,
    centerWhenMissing: true,
    revealTarget: true,
  };
}

const MODES_STEP = controlStep('mode-toggle', 'bottom', {
  title: 'Switch perspectives',
  body: 'Look at your project as a model, as views, or as metrics.',
});

/** The tour for people who can edit the project, in order. */
export const EDITOR_TOUR_STEPS: readonly TourStep[] = [
  controlStep('add-meta-models', 'right', {
    title: 'Start by adding meta-models',
    body: 'Open your library and add .ecore meta-models to the canvas.',
  }, { advanceOnTargetClick: true }),
  modelStep({
    title: 'Connect your models',
    body: 'Drag from the dot on a model\'s edge to another model to link them. Double-click a model to see its classes.',
  }),
  MODES_STEP,
  controlStep('check-build', 'right', {
    title: 'Check before you publish',
    body: 'Check build finds problems early. Press Ctrl+S to save your work.',
  }),
  controlStep('publish', 'bottom', {
    title: 'Publish a version',
    body: 'When the build is clean, publish it so others can open and download it.',
  }),
  // People who can't share still see who is on the project.
  controlStep('share', 'bottom', {
    title: 'Work together',
    body: 'See who is on this project and invite others to view or edit it.',
  }, { targets: [tourTarget('share'), tourTarget('people')], advanceOnTargetClick: true }),
];

/** The tour for view-only people, in order. */
export const VIEWER_TOUR_STEPS: readonly TourStep[] = [
  modelStep({
    title: 'Explore the models',
    body: 'Double-click a model to browse its classes. The lines between models are reactions.',
  }),
  MODES_STEP,
  controlStep('view-reaction', 'right', {
    title: 'Read the reactions',
    body: 'Select a line between two models, then click here to see its reaction code.',
  }),
  controlStep('download', 'right', {
    title: 'Take it with you',
    body: 'Download the project, or a runnable build of the latest published version.',
  }),
  controlStep('people', 'bottom', {
    title: 'See who is here',
    body: 'Check who has access to this project and who is working on it right now.',
  }),
];

/** The tour steps for an editor or a view-only user, in order. */
export function projectTourSteps(readOnly: boolean): TourStep[] {
  return [...(readOnly ? VIEWER_TOUR_STEPS : EDITOR_TOUR_STEPS)];
}

export function hasSeenProjectTour(): boolean {
  try {
    return localStorage.getItem(PROJECT_TOUR_STORAGE_KEY) === 'done';
  } catch {
    // Without storage the tour would show on every visit; treat it as seen instead.
    return true;
  }
}

export function markProjectTourSeen(): void {
  try {
    localStorage.setItem(PROJECT_TOUR_STORAGE_KEY, 'done');
  } catch {
    // Nothing to do: the tour simply shows again next time.
  }
}
