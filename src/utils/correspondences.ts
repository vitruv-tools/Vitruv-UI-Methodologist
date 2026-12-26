/**
 * Which class of one meta model corresponds to which class of another (#813).
 *
 * The class pairs come from the fine-granular relations, i.e. from the low-code reactions. Reactions
 * written by hand only say on the level of files which meta models they connect; their class pairs
 * will come from the analysis report of the build (vitruv-tools/methodologistUI-backend#501).
 */
import type { Edge, Node } from 'reactflow';
import { metaModelDocumentId } from '../components/flow/flowCanvasCollaboration';
import type { EditableVsumMetaModelRelation } from '../types/EditableVsumDetails';
import type { EditableFineGranularMetaModelRelation } from '../types/FineGranularMetaModelRelation';
import {
  extractClassFromElementPath,
  extractElementFromEObjectId,
  extractNsUriFromEcore,
} from './EcoreIdentifiers';
import { parseEcoreUml } from './ecoreToUml';
import { resolveLowCodeReactionDiscriminator } from './lowCodeReactionPayload';

/** Two meta models with a relation in at least one direction. */
export interface RelatedMetaModels {
  /** The same for both directions, so A → B and B → A are one entry. */
  id: string;
  left: Node;
  right: Node;
}

export interface CorrespondenceClass {
  name: string;
  isAbstract: boolean;
}

export interface CorrespondenceMetaModel {
  nodeId: string;
  /** The library ID that relations refer to. */
  sourceId: number;
  name: string;
  nsUri: string;
  classes: CorrespondenceClass[];
}

export type CorrespondenceDirection = 'leftToRight' | 'rightToLeft';

/** One reaction that connects two classes. */
export interface CorrespondenceMapping {
  label: string;
  direction: CorrespondenceDirection;
  /** The connected elements in the direction of the reaction, e.g. `Person.name → Member.firstName`. */
  description: string;
  relation: EditableFineGranularMetaModelRelation;
}

/** Tells the mappings of two classes apart; their labels can be the same. */
export const mappingKey = ({ direction, relation }: CorrespondenceMapping): string => (
  `${direction}|${relation.sourceId}|${relation.targetId}`
);

/** A class of each meta model and the reactions that connect the two. */
export interface ClassCorrespondence {
  id: string;
  leftClass: string;
  rightClass: string;
  mappings: CorrespondenceMapping[];
}

export interface CorrespondenceOverview {
  left: CorrespondenceMetaModel;
  right: CorrespondenceMetaModel;
  correspondences: ClassCorrespondence[];
  /** Mappings to a class that is no longer in its meta model, e.g. because it was renamed. */
  unresolved: CorrespondenceMapping[];
}

function relatedMetaModelsId(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

export function metaModelLabel(node: Node): string {
  const name = node.data?.displayName ?? node.data?.fileName;
  return typeof name === 'string' ? name.replace(/\.ecore$/i, '') : 'Meta model';
}

/** The entry of {@link findRelatedMetaModels} a relation on the canvas belongs to. */
export function relatedMetaModelsIdOfEdge(edge: Edge, nodes: readonly Node[]): string | undefined {
  const source = nodes.find(node => node.id === edge.source);
  const target = nodes.find(node => node.id === edge.target);
  const sourceId = source && metaModelDocumentId(source);
  const targetId = target && metaModelDocumentId(target);
  if (sourceId === undefined || targetId === undefined) return undefined;
  return relatedMetaModelsId(sourceId, targetId);
}

/**
 * The meta models on the canvas that are related, each pair once. A relation can be only on the
 * canvas (just drawn) or only in the store (it has nothing but low-code reactions), so both count.
 */
export function findRelatedMetaModels(
  nodes: readonly Node[],
  edges: readonly Edge[],
  relations: readonly EditableVsumMetaModelRelation[],
): RelatedMetaModels[] {
  const boxes = nodes.filter(node => node.type === 'ecoreFile');
  const found = new Map<string, RelatedMetaModels>();
  const add = (left: Node | undefined, right: Node | undefined) => {
    if (!left || !right || left === right) return;
    const leftId = metaModelDocumentId(left);
    const rightId = metaModelDocumentId(right);
    if (leftId === undefined || rightId === undefined) return;
    const id = relatedMetaModelsId(leftId, rightId);
    if (!found.has(id)) found.set(id, { id, left, right });
  };

  for (const edge of edges) {
    if (edge.type !== 'reactions') continue;
    add(boxes.find(node => node.id === edge.source), boxes.find(node => node.id === edge.target));
  }
  for (const relation of relations) {
    add(
      boxes.find(node => metaModelDocumentId(node) === relation.sourceId),
      boxes.find(node => metaModelDocumentId(node) === relation.targetId),
    );
  }
  return [...found.values()];
}

/** Reads the classes of a meta model box on the canvas. */
export function readCorrespondenceMetaModel(node: Node): CorrespondenceMetaModel {
  const content = typeof node.data?.fileContent === 'string' ? node.data.fileContent : '';
  const classes = new Map<string, CorrespondenceClass>();
  for (const { name, isAbstract } of parseEcoreUml(content)?.model.classes ?? []) {
    // Relations name a class without its package, so classes of the same name can't be told apart.
    if (!classes.has(name)) classes.set(name, { name, isAbstract });
  }
  return {
    nodeId: node.id,
    sourceId: metaModelDocumentId(node) ?? -1,
    name: metaModelLabel(node),
    nsUri: node.data?.nsUri || extractNsUriFromEcore(content) || metaModelLabel(node),
    classes: [...classes.values()],
  };
}

/** What a line says about a low-code reaction: its name, or its template while it has none. */
export function lowCodeReactionLabel(relation: EditableFineGranularMetaModelRelation): string {
  const request = relation.lowCodeReactionRequestBase;
  const reactionName = request?.reactionName;
  if (typeof reactionName === 'string' && reactionName.trim() !== '') return reactionName.trim();
  const template = resolveLowCodeReactionDiscriminator(request);
  if (template === undefined) return 'Not configured yet';
  const words = template.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function toMapping(
  relation: EditableFineGranularMetaModelRelation,
  direction: CorrespondenceDirection,
): CorrespondenceMapping {
  const from = extractElementFromEObjectId(relation.sourceId);
  const to = extractElementFromEObjectId(relation.targetId);
  return { label: lowCodeReactionLabel(relation), direction, description: `${from} → ${to}`, relation };
}

function classOf(elementId: string): string {
  return extractClassFromElementPath(extractElementFromEObjectId(elementId));
}

/** Groups the mappings between two meta models, in both directions, by the classes they connect. */
export function buildCorrespondenceOverview(
  left: CorrespondenceMetaModel,
  right: CorrespondenceMetaModel,
  relations: readonly EditableVsumMetaModelRelation[],
): CorrespondenceOverview {
  const leftNames = new Set(left.classes.map(cls => cls.name));
  const rightNames = new Set(right.classes.map(cls => cls.name));
  const byClasses = new Map<string, ClassCorrespondence>();
  const unresolved: CorrespondenceMapping[] = [];

  const add = (relation: EditableFineGranularMetaModelRelation, direction: CorrespondenceDirection) => {
    const mapping = toMapping(relation, direction);
    const [leftElement, rightElement] = direction === 'leftToRight'
      ? [relation.sourceId, relation.targetId]
      : [relation.targetId, relation.sourceId];
    const leftClass = classOf(leftElement);
    const rightClass = classOf(rightElement);
    if (!leftNames.has(leftClass) || !rightNames.has(rightClass)) {
      unresolved.push(mapping);
      return;
    }
    const id = `${leftClass}|${rightClass}`;
    const existing = byClasses.get(id);
    if (existing) existing.mappings.push(mapping);
    else byClasses.set(id, { id, leftClass, rightClass, mappings: [mapping] });
  };

  for (const { sourceId, targetId, fineGranularMetaModelRelationSet: fines } of relations) {
    if (sourceId === left.sourceId && targetId === right.sourceId) {
      fines.forEach(fine => add(fine, 'leftToRight'));
    } else if (sourceId === right.sourceId && targetId === left.sourceId) {
      fines.forEach(fine => add(fine, 'rightToLeft'));
    }
  }
  return { left, right, correspondences: [...byClasses.values()], unresolved };
}
