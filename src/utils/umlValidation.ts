import { UMLBrokenReference, UMLClass, UMLModel, UMLRelationship } from './ecoreToUml';
import { normalizeMultiplicityDisplay } from './umlMultiplicity';

/** What a validation issue is about; clicking the issue selects it. */
export type UmlValidationTarget =
  | { kind: 'class'; classId: string }
  | { kind: 'attribute' | 'operation'; classId: string; memberId: string }
  | { kind: 'relationship'; relationshipId: string; classId: string };

export interface UmlValidationIssue {
  severity: 'warning' | 'error';
  message: string;
  target?: UmlValidationTarget;
}

const isLive = <T extends { deleted?: boolean }>(item: T): boolean => item.deleted !== true;
const nameKey = (name: string | undefined): string => (name ?? '').trim().toLowerCase();
const displayName = (cls: UMLClass): string => cls.name.trim() || '(unnamed)';

function classTarget(cls: UMLClass): UmlValidationTarget {
  return { kind: 'class', classId: cls.id };
}

function relationshipTarget(rel: UMLRelationship): UmlValidationTarget {
  return { kind: 'relationship', relationshipId: rel.id, classId: rel.sourceId };
}

function validateClassNames(classes: UMLClass[], issues: UmlValidationIssue[]): void {
  const seen = new Set<string>();
  const reported = new Set<string>();
  for (const cls of classes) {
    const key = nameKey(cls.name);
    if (!key) {
      issues.push({ severity: 'error', message: 'A class has an empty name', target: classTarget(cls) });
      continue;
    }
    if (seen.has(key) && !reported.has(key)) {
      reported.add(key);
      issues.push({
        severity: 'warning',
        message: `Duplicate class name "${cls.name}"`,
        target: classTarget(cls),
      });
    }
    seen.add(key);
  }
}

/** Report every member whose name was already used by an earlier member of the same list. */
function reportDuplicates<T>(
  items: T[],
  nameOf: (item: T) => string | undefined,
  report: (item: T, name: string) => void,
): void {
  const seen = new Set<string>();
  for (const item of items) {
    const key = nameKey(nameOf(item));
    if (!key) continue;
    if (seen.has(key)) report(item, (nameOf(item) ?? '').trim());
    seen.add(key);
  }
}

function validateClassMembers(
  cls: UMLClass,
  references: UMLRelationship[],
  issues: UmlValidationIssue[],
): void {
  const clsName = displayName(cls);
  const attributes = cls.attributes.filter(isLive);
  const operations = (cls.operations ?? []).filter(isLive);

  reportDuplicates(attributes, attr => attr.name, (attr, name) => issues.push({
    severity: 'warning',
    message: `Class "${clsName}": duplicate attribute "${name}"`,
    target: { kind: 'attribute', classId: cls.id, memberId: attr.id },
  }));
  reportDuplicates(operations, op => op.name, (op, name) => issues.push({
    severity: 'warning',
    message: `Class "${clsName}": duplicate operation "${name}"`,
    target: { kind: 'operation', classId: cls.id, memberId: op.id },
  }));
  reportDuplicates(references, rel => rel.label, (rel, name) => issues.push({
    severity: 'warning',
    message: `Class "${clsName}": duplicate reference "${name}"`,
    target: relationshipTarget(rel),
  }));

  const attributeNames = new Set(attributes.map(attr => nameKey(attr.name)).filter(Boolean));
  for (const rel of references) {
    const key = nameKey(rel.label);
    if (key && attributeNames.has(key)) {
      issues.push({
        severity: 'warning',
        message: `Class "${clsName}": reference "${rel.label?.trim()}" has the same name as an attribute`,
        target: relationshipTarget(rel),
      });
    }
  }
}

function brokenReferenceMessage(cls: UMLClass, { kind, name, targetName }: UMLBrokenReference): string {
  const clsName = displayName(cls);
  if (kind === 'supertype') return `Class "${clsName}" inherits from missing class "${targetName}"`;
  if (kind === 'attribute') return `Attribute ${clsName}.${name} has the missing type "${targetName}"`;
  return `Reference ${clsName}.${name} points to missing class "${targetName}"`;
}

/** References to classes that do not exist. Adding a class with the missing name solves them. */
function validateBrokenReferences(liveClasses: UMLClass[], issues: UmlValidationIssue[]): void {
  const liveNames = new Set(liveClasses.map(cls => cls.name));
  for (const cls of liveClasses) {
    for (const reference of cls.brokenReferences ?? []) {
      if (liveNames.has(reference.targetName)) continue;
      issues.push({ severity: 'error', message: brokenReferenceMessage(cls, reference), target: classTarget(cls) });
    }
  }
}

interface Bounds {
  lower: number;
  /** `-1` means unbounded (`*`). */
  upper: number;
}

/** Checks a multiplicity such as `1`, `0..*` or `*`; returns what is wrong with it, or `null` if it is valid. */
export function checkMultiplicity(raw?: string | null): string | null {
  const text = normalizeMultiplicityDisplay(raw);
  if (!text) return null;
  const parsed = parseBounds(text);
  if (!parsed) return `"${text}" is not a valid multiplicity`;
  const { lower, upper } = parsed;
  if (lower < 0) return `lower bound ${lower} is negative`;
  if (upper === 0) return 'upper bound is 0';
  if (upper !== -1 && lower > upper) return `lower bound ${lower} is greater than upper bound ${upper} (${text})`;
  return null;
}

function parseBound(text: string): number | null {
  const value = text.trim();
  return /^-?\d+$/.test(value) ? Number(value) : null;
}

function parseBounds(text: string): Bounds | null {
  if (text === '*') return { lower: 0, upper: -1 };
  const [lowerText, upperText = lowerText] = text.split('..');
  const lower = parseBound(lowerText);
  const upper = upperText.trim() === '*' ? -1 : parseBound(upperText);
  return lower === null || upper === null ? null : { lower, upper };
}

function relationshipName(rel: UMLRelationship, classesById: Map<string, UMLClass>): string {
  const source = classesById.get(rel.sourceId);
  const sourceName = source ? displayName(source) : '?';
  const label = rel.label?.trim();
  return label ? `${sourceName}.${label}` : `from "${sourceName}"`;
}

function validateRelationship(
  rel: UMLRelationship,
  classesById: Map<string, UMLClass>,
  issues: UmlValidationIssue[],
): void {
  const source = classesById.get(rel.sourceId);
  const target = classesById.get(rel.targetId);
  const isInheritance = rel.type === 'inheritance';
  const what = isInheritance ? 'Inheritance' : `Reference ${relationshipName(rel, classesById)}`;
  const issueTarget = relationshipTarget(rel);

  if (!source || !target) {
    issues.push({
      severity: 'error',
      message: `${what} points to a missing class`,
      target: issueTarget,
    });
    return;
  }
  if (source.deleted === true || target.deleted === true) {
    const deleted = source.deleted === true ? source : target;
    issues.push({
      severity: 'warning',
      message: `${what} points to deleted class "${deleted.name}"`,
      target: issueTarget,
    });
  }
  if (isInheritance) return;

  for (const [end, multiplicity] of [['source', rel.sourceMultiplicity], ['target', rel.targetMultiplicity]] as const) {
    const problem = checkMultiplicity(multiplicity);
    if (problem) {
      issues.push({
        severity: 'error',
        message: `${what}: ${end} ${problem}`,
        target: issueTarget,
      });
    }
  }
}

/** The live parents of every live class; a parent that is inherited twice is listed once. */
function liveParentIds(liveClasses: UMLClass[], inheritance: UMLRelationship[]): Map<string, Set<string>> {
  const parentIds = new Map(liveClasses.map(cls => [cls.id, new Set<string>()]));
  for (const rel of inheritance) {
    if (parentIds.has(rel.targetId)) parentIds.get(rel.sourceId)?.add(rel.targetId);
  }
  return parentIds;
}

/** The inheritance cycles found by a depth-first search, each as the ids of its classes. */
function findInheritanceCycles(parentIds: Map<string, Set<string>>): string[][] {
  const cycles: string[][] = [];
  const done = new Set<string>();

  const visit = (id: string, path: string[]): void => {
    if (done.has(id)) return;
    const start = path.indexOf(id);
    if (start !== -1) {
      cycles.push(path.slice(start));
      return;
    }
    for (const parentId of parentIds.get(id) ?? []) visit(parentId, [...path, id]);
    done.add(id);
  };

  for (const id of parentIds.keys()) visit(id, []);
  return cycles;
}

function validateInheritanceCycles(
  liveClasses: UMLClass[],
  inheritance: UMLRelationship[],
  issues: UmlValidationIssue[],
): void {
  const names = new Map(liveClasses.map(cls => [cls.id, displayName(cls)]));
  for (const cycle of findInheritanceCycles(liveParentIds(liveClasses, inheritance))) {
    const [firstId] = cycle;
    const path = [...cycle, firstId].map(id => names.get(id)).join(' → ');
    issues.push({
      severity: 'error',
      message: cycle.length === 1
        ? `Class "${names.get(firstId)}" inherits from itself`
        : `Inheritance cycle: ${path}`,
      target: { kind: 'class', classId: firstId },
    });
  }
}

/**
 * All problems of a UML model. Deleted classes, members and relationships are skipped, but live
 * relationships that point to a deleted or missing class are reported.
 */
export function validateUmlModel(model: UMLModel, allClasses?: UMLClass[]): UmlValidationIssue[] {
  const issues: UmlValidationIssue[] = [];
  const knownClasses = allClasses ?? model.classes;
  const classesById = new Map(knownClasses.map(cls => [cls.id, cls]));
  const liveClasses = model.classes.filter(isLive);
  const liveRelationships = model.relationships.filter(isLive);
  const inheritance = liveRelationships.filter(rel => rel.type === 'inheritance');

  validateClassNames(liveClasses, issues);
  for (const cls of liveClasses) {
    const references = liveRelationships.filter(rel => rel.type !== 'inheritance' && rel.sourceId === cls.id);
    validateClassMembers(cls, references, issues);
  }
  for (const rel of liveRelationships) validateRelationship(rel, classesById, issues);
  validateBrokenReferences(liveClasses, issues);
  validateInheritanceCycles(liveClasses, inheritance, issues);

  return issues;
}

export function hasUmlValidationErrors(issues: UmlValidationIssue[]): boolean {
  return issues.some(i => i.severity === 'error');
}
