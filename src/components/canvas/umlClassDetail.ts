/**
 * Level of detail of UML class boxes.
 *
 * The detail level decides which sections a box has and therefore its size, so it feeds into
 * the layout. The zoom tier only changes what is drawn inside the unchanged box: when zoomed
 * out, the member lists are unreadable anyway.
 */

/** `all`: attributes and operations; `attributes`: no operations; `names`: class name only. */
export type UmlClassDetail = 'all' | 'attributes' | 'names';

export const UML_CLASS_DETAIL_OPTIONS: ReadonlyArray<{ value: UmlClassDetail; label: string }> = [
  { value: 'all', label: 'Show all' },
  { value: 'attributes', label: 'Attributes only' },
  { value: 'names', label: 'Names only' },
];

/** Per-class detail that differs from the diagram-wide level (collapsed or expanded classes). */
export type UmlClassDetailOverrides = Readonly<Record<string, UmlClassDetail>>;

/** `full`: normal boxes; `names`: only class names; `shapes`: plain rectangles. */
export type UmlZoomTier = 'full' | 'names' | 'shapes';

/** Below this zoom, boxes only show the class name. */
export const UML_NAMES_ONLY_ZOOM = 0.5;
/** Below this zoom, boxes are drawn as plain rectangles. */
export const UML_SHAPES_ONLY_ZOOM = 0.25;

export function getUmlZoomTier(scale: number): UmlZoomTier {
  if (scale < UML_SHAPES_ONLY_ZOOM) return 'shapes';
  if (scale < UML_NAMES_ONLY_ZOOM) return 'names';
  return 'full';
}

export function resolveUmlClassDetail(
  classId: string,
  level: UmlClassDetail,
  overrides: UmlClassDetailOverrides,
): UmlClassDetail {
  return overrides[classId] ?? level;
}

export function showsUmlAttributes(detail: UmlClassDetail): boolean {
  return detail !== 'names';
}

export function showsUmlOperations(detail: UmlClassDetail): boolean {
  return detail === 'all';
}

/** Collapse a class to its name, or expand a collapsed class to all members. */
export function toggleUmlClassCollapsed(
  overrides: UmlClassDetailOverrides,
  classId: string,
  level: UmlClassDetail,
): UmlClassDetailOverrides {
  const current = resolveUmlClassDetail(classId, level, overrides);
  const next: UmlClassDetail = current === 'names' ? 'all' : 'names';
  const rest = Object.fromEntries(Object.entries(overrides).filter(([id]) => id !== classId));
  return next === level ? rest : { ...rest, [classId]: next };
}
