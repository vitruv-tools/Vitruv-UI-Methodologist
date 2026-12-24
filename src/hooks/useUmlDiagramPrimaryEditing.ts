import {
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import {
  isClassNameTaken,
  nextUniqueClassName,
  removeAttributeFromClass,
  removeOperationFromClass,
  updateClassAttribute,
  updateClassById,
  updateClassOperation,
} from '../components/canvas/umlDiagramClassTransforms';
import { UML_CLASS_BOX_EDIT_WIDTH } from '../components/canvas/umlDiagramClassMetrics';
import type {
  UmlDiagramClass,
  UmlDiagramEditState,
} from '../components/canvas/umlDiagramTypes';
import {
  type UMLAttribute,
  type UMLOperation,
  type UMLRelationship,
  type UMLVisibility,
  nextUniqueAttributeName,
  nextUniqueOperationName,
  normalizeAttributeTypeDisplay,
  normalizeOperationReturnType,
  UML_NEW_CLASS_ORIGIN,
} from '../utils/ecoreToUml';
import { createUmlElementId } from '../utils/umlIds';
import type { UmlViewport } from '../utils/umlLayoutStorage';

export interface UseUmlDiagramPrimaryEditingOptions {
  classes: UmlDiagramClass[];
  relationships: UMLRelationship[];
  setClasses: Dispatch<SetStateAction<UmlDiagramClass[]>>;
  setRelationships: Dispatch<SetStateAction<UMLRelationship[]>>;
  setSelectedClassId: Dispatch<SetStateAction<string | null>>;
  setSelectedRelationshipId: Dispatch<SetStateAction<string | null>>;
  setConnectSourceId: Dispatch<SetStateAction<string | null>>;
  recordChange: () => void;
  containerRef: RefObject<HTMLElement | null>;
  getCurrentViewport: () => UmlViewport;
  getCurrentLayoutOffset: () => { offsetX: number; offsetY: number };
  /** Currently selected classes; dragging one of them moves all of them. */
  getSelectedClassIds?: () => string[];
  /** Called with the classes after a drag moved them, e.g. to write shared positions live. */
  onClassMoved?: (classes: UmlDiagramClass[], movedIds: ReadonlySet<string>) => void;
  /** Names of the file's enums and data types, which a class must not take. */
  reservedClassNames?: readonly string[];
  /** Called instead of renaming when the new class name is already taken. */
  onClassNameRejected?: (name: string) => void;
  /**
   * In a project: deleting greys the element out instead of removing it, so it can be restored.
   * Outside projects the element is removed, as before.
   */
  keepDeleted?: boolean;
}

export interface UseUmlDiagramPrimaryEditingResult {
  edit: UmlDiagramEditState | null;
  startNameEdit: (classId: string) => void;
  startAttributeEdit: (classId: string, attributeId: string) => void;
  startOperationEdit: (classId: string, operationId: string) => void;
  changeEdit: (edit: UmlDiagramEditState) => void;
  cancelEdit: () => void;
  flushPendingEdit: () => void;
  saveName: (classId: string, name: string) => void;
  saveAttribute: (
    classId: string,
    attributeId: string,
    name: string,
    type: string,
    visibility: UMLVisibility,
    documentation?: string,
  ) => void;
  saveOperation: (
    classId: string,
    operationId: string,
    name: string,
    returnType: string,
    visibility: UMLVisibility,
    documentation?: string,
  ) => void;
  addAttribute: (classId: string) => void;
  deleteAttribute: (classId: string, attributeId: string) => void;
  addOperation: (classId: string) => void;
  deleteOperation: (classId: string, operationId: string) => void;
  addClass: () => void;
  deleteClass: (classId: string) => void;
  /** Deletes all given classes and their relationships as one undo step. */
  deleteClasses: (classIds: string[]) => void;
  updateClass: (
    classId: string,
    patch: Partial<Pick<
      UmlDiagramClass,
      'name' | 'isAbstract' | 'isInterface' | 'documentation'
    >>,
  ) => void;
  getInheritanceParentIds: (classId: string) => string[];
  addInheritanceParent: (classId: string, parentId: string) => void;
  removeInheritanceParent: (classId: string, parentId: string) => void;
  beginClassDrag: () => void;
  moveClass: (classId: string, x: number, y: number) => void;
  finishClassDrag: () => void;
  addRelationship: (sourceId: string, targetId: string) => boolean;
  deleteRelationship: (relationshipId: string) => void;
  updateRelationship: (
    relationshipId: string,
    patch: Partial<UMLRelationship>,
  ) => void;
}

const NO_RESERVED_NAMES: readonly string[] = [];

export function useUmlDiagramPrimaryEditing(
  {
    classes,
    relationships,
    setClasses,
    setRelationships,
    setSelectedClassId,
    setSelectedRelationshipId,
    setConnectSourceId,
    recordChange,
    containerRef,
    getCurrentViewport,
    getCurrentLayoutOffset,
    getSelectedClassIds,
    onClassMoved,
    reservedClassNames = NO_RESERVED_NAMES,
    onClassNameRejected,
    keepDeleted = false,
  }: UseUmlDiagramPrimaryEditingOptions,
): UseUmlDiagramPrimaryEditingResult {
  const [edit, setEdit] = useState<UmlDiagramEditState | null>(null);
  const editRef = useRef<UmlDiagramEditState | null>(null);
  const classesRef = useRef(classes);
  const relationshipsRef = useRef(relationships);
  const dragHistorySavedRef = useRef(false);
  /** Start positions of the classes moved by the current drag. */
  const dragGroupRef = useRef<Map<string, { x: number; y: number }> | null>(null);
  editRef.current = edit;
  classesRef.current = classes;
  relationshipsRef.current = relationships;

  const saveName = useCallback((classId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) {
      setEdit(null);
      return;
    }
    if (isClassNameTaken(classesRef.current, trimmed, classId, reservedClassNames)) {
      setEdit(null);
      onClassNameRejected?.(trimmed);
      return;
    }
    recordChange();
    setClasses(previousClasses => updateClassById(
      previousClasses,
      classId,
      classItem => ({ ...classItem, name: trimmed }),
    ));
    setEdit(null);
  }, [onClassNameRejected, recordChange, reservedClassNames, setClasses]);

  const saveAttribute = useCallback((
    classId: string,
    attributeId: string,
    name: string,
    type: string,
    visibility: UMLVisibility,
    documentation?: string,
  ) => {
    recordChange();
    setClasses(previousClasses => updateClassAttribute(
      previousClasses,
      classId,
      attributeId,
      name,
      type,
      visibility,
      documentation,
    ));
    setEdit(null);
  }, [recordChange, setClasses]);

  const saveOperation = useCallback((
    classId: string,
    operationId: string,
    name: string,
    returnType: string,
    visibility: UMLVisibility,
    documentation?: string,
  ) => {
    recordChange();
    setClasses(previousClasses => updateClassOperation(
      previousClasses,
      classId,
      operationId,
      name,
      returnType,
      visibility,
      documentation,
    ));
    setEdit(null);
  }, [recordChange, setClasses]);

  const flushPendingEdit = useCallback(() => {
    const pending = editRef.current;
    if (!pending) return;

    const active = document.activeElement as HTMLElement | null;
    if (
      active
      && (
        active.tagName === 'INPUT'
        || active.tagName === 'SELECT'
        || active.tagName === 'TEXTAREA'
      )
    ) {
      active.blur();
      return;
    }

    if (pending.kind === 'attr') {
      saveAttribute(
        pending.classId,
        pending.attrId,
        pending.name,
        pending.type,
        pending.visibility,
        pending.documentation,
      );
    } else if (pending.kind === 'op') {
      saveOperation(
        pending.classId,
        pending.opId,
        pending.name,
        pending.returnType,
        pending.visibility,
        pending.documentation,
      );
    } else if (pending.kind === 'name') {
      saveName(pending.classId, pending.val);
    }
  }, [saveAttribute, saveName, saveOperation]);

  const startNameEdit = useCallback((classId: string) => {
    flushPendingEdit();
    const classItem = classesRef.current.find(
      candidate => candidate.id === classId,
    )!;
    if (classItem.deleted) return;
    setEdit({
      classId,
      kind: 'name',
      val: classItem.name,
    });
  }, [flushPendingEdit]);

  const startAttributeEdit = useCallback((
    classId: string,
    attributeId: string,
  ) => {
    flushPendingEdit();
    const classItem = classesRef.current.find(
      candidate => candidate.id === classId,
    )!;
    const attribute = classItem.attributes.find(
      candidate => candidate.id === attributeId,
    )!;
    if (classItem.deleted || attribute.deleted) return;
    setEdit({
      classId,
      kind: 'attr',
      attrId: attributeId,
      name: attribute.name,
      type: normalizeAttributeTypeDisplay(attribute.type),
      visibility: attribute.visibility,
      documentation: attribute.documentation,
    });
  }, [flushPendingEdit]);

  const startOperationEdit = useCallback((
    classId: string,
    operationId: string,
  ) => {
    flushPendingEdit();
    const classItem = classesRef.current.find(
      candidate => candidate.id === classId,
    )!;
    const operation = classItem.operations.find(
      candidate => candidate.id === operationId,
    )!;
    if (classItem.deleted || operation.deleted) return;
    setEdit({
      classId,
      kind: 'op',
      opId: operationId,
      name: operation.name,
      returnType: normalizeOperationReturnType(operation.returnType),
      visibility: operation.visibility,
      documentation: operation.documentation,
    });
  }, [flushPendingEdit]);

  const changeEdit = useCallback((nextEdit: UmlDiagramEditState) => {
    setEdit(nextEdit);
  }, []);

  const cancelEdit = useCallback(() => {
    setEdit(null);
  }, []);

  const addAttribute = useCallback((classId: string) => {
    flushPendingEdit();
    const classItem = classesRef.current.find(
      candidate => candidate.id === classId,
    );
    if (classItem?.deleted) return;
    recordChange();
    const uniqueName = nextUniqueAttributeName(
      classItem?.attributes.map(attribute => attribute.name) ?? [],
    );
    const newAttribute: UMLAttribute = {
      id: createUmlElementId(),
      name: uniqueName,
      type: 'String',
      visibility: '+',
    };
    setClasses(previousClasses => updateClassById(
      previousClasses,
      classId,
      previousClass => ({
        ...previousClass,
        attributes: [...previousClass.attributes, newAttribute],
      }),
    ));
    setEdit({
      classId,
      kind: 'attr',
      attrId: newAttribute.id,
      name: newAttribute.name,
      type: newAttribute.type,
      visibility: '+',
      documentation: '',
    });
  }, [flushPendingEdit, recordChange, setClasses]);

  const addOperation = useCallback((classId: string) => {
    flushPendingEdit();
    const classItem = classesRef.current.find(
      candidate => candidate.id === classId,
    );
    if (classItem?.deleted) return;
    recordChange();
    const uniqueName = nextUniqueOperationName(
      classItem?.operations.map(operation => operation.name) ?? [],
    );
    const newOperation: UMLOperation = {
      id: createUmlElementId(),
      name: uniqueName,
      returnType: 'Void',
      visibility: '+',
    };
    setClasses(previousClasses => updateClassById(
      previousClasses,
      classId,
      previousClass => ({
        ...previousClass,
        operations: [...previousClass.operations, newOperation],
      }),
    ));
    setEdit({
      classId,
      kind: 'op',
      opId: newOperation.id,
      name: newOperation.name,
      returnType: newOperation.returnType,
      visibility: '+',
      documentation: '',
    });
  }, [flushPendingEdit, recordChange, setClasses]);

  const deleteAttribute = useCallback((
    classId: string,
    attributeId: string,
  ) => {
    recordChange();
    setClasses(previousClasses => updateClassById(
      previousClasses,
      classId,
      classItem => (
        keepDeleted
          ? {
            ...classItem,
            attributes: classItem.attributes.map(attribute => (
              attribute.id === attributeId ? { ...attribute, deleted: true } : attribute
            )),
          }
          : removeAttributeFromClass(classItem, attributeId)
      ),
    ));
  }, [keepDeleted, recordChange, setClasses]);

  const deleteOperation = useCallback((
    classId: string,
    operationId: string,
  ) => {
    recordChange();
    setClasses(previousClasses => updateClassById(
      previousClasses,
      classId,
      classItem => (
        keepDeleted
          ? {
            ...classItem,
            operations: classItem.operations.map(operation => (
              operation.id === operationId ? { ...operation, deleted: true } : operation
            )),
          }
          : removeOperationFromClass(classItem, operationId)
      ),
    ));
  }, [keepDeleted, recordChange, setClasses]);

  const deleteClasses = useCallback((classIds: string[]) => {
    if (classIds.length === 0) return;
    const deletedIds = new Set(classIds);
    recordChange();
    if (keepDeleted) {
      setClasses(previousClasses => previousClasses.map(classItem => (
        deletedIds.has(classItem.id)
          ? {
            ...classItem,
            deleted: true,
            attributes: classItem.attributes.map(attribute => ({ ...attribute, deleted: true })),
            operations: classItem.operations.map(operation => ({ ...operation, deleted: true })),
          }
          : classItem
      )));
      setRelationships(previousRelationships => previousRelationships.map(relationship => (
        deletedIds.has(relationship.sourceId) ? { ...relationship, deleted: true } : relationship
      )));
    } else {
      setClasses(previousClasses => previousClasses.filter(
        classItem => !deletedIds.has(classItem.id),
      ));
      setRelationships(previousRelationships => previousRelationships.filter(
        relationship => !deletedIds.has(relationship.sourceId)
          && !deletedIds.has(relationship.targetId),
      ));
    }
    setSelectedClassId(previousId => (
      previousId !== null && deletedIds.has(previousId) && !keepDeleted ? null : previousId
    ));
    setConnectSourceId(previousId => (
      previousId !== null && deletedIds.has(previousId) ? null : previousId
    ));
    setEdit(previousEdit => (
      previousEdit && deletedIds.has(previousEdit.classId) ? null : previousEdit
    ));
  }, [
    keepDeleted,
    recordChange,
    setClasses,
    setConnectSourceId,
    setRelationships,
    setSelectedClassId,
  ]);

  const deleteClass = useCallback((classId: string) => {
    deleteClasses([classId]);
  }, [deleteClasses]);

  const addClass = useCallback(() => {
    recordChange();
    const element = containerRef.current;
    const { x: viewportX, y: viewportY, scale } = getCurrentViewport();
    const offset = getCurrentLayoutOffset();
    let x = 200;
    let y = 120;
    if (element) {
      x = (element.clientWidth / 2 - viewportX) / scale
        - offset.offsetX
        - UML_CLASS_BOX_EDIT_WIDTH / 2;
      y = (element.clientHeight / 2 - viewportY) / scale
        - offset.offsetY
        - 72;
    }

    const name = nextUniqueClassName([
      ...classesRef.current.map(classItem => classItem.name),
      ...reservedClassNames,
    ]);
    const id = createUmlElementId();
    const newClass: UmlDiagramClass = {
      id,
      name,
      originId: UML_NEW_CLASS_ORIGIN,
      isAbstract: false,
      isInterface: false,
      attributes: [],
      operations: [],
      x,
      y,
    };
    setClasses(previousClasses => [...previousClasses, newClass]);
    setSelectedClassId(id);
  }, [
    containerRef,
    getCurrentLayoutOffset,
    getCurrentViewport,
    recordChange,
    setClasses,
    setSelectedClassId,
    reservedClassNames,
  ]);

  const updateClass = useCallback((
    classId: string,
    patch: Partial<Pick<
      UmlDiagramClass,
      'name' | 'isAbstract' | 'isInterface' | 'documentation'
    >>,
  ) => {
    const requestedName = patch.name?.trim();
    if (requestedName
      && isClassNameTaken(classesRef.current, requestedName, classId, reservedClassNames)) {
      onClassNameRejected?.(requestedName);
      return;
    }
    recordChange();
    const nextPatch = { ...patch };
    if (nextPatch.name !== undefined) {
      const trimmed = nextPatch.name.trim();
      if (!trimmed) return;
      nextPatch.name = trimmed;
    }
    setClasses(previousClasses => updateClassById(
      previousClasses,
      classId,
      classItem => ({ ...classItem, ...nextPatch }),
    ));
  }, [onClassNameRejected, recordChange, reservedClassNames, setClasses]);

  const getInheritanceParentIds = useCallback((classId: string) => (
    relationshipsRef.current
      .filter(relationship => (
        relationship.type === 'inheritance'
          && relationship.sourceId === classId
      ))
      .map(relationship => relationship.targetId)
  ), []);

  const addInheritanceParent = useCallback((
    classId: string,
    parentId: string,
  ) => {
    if (!parentId || parentId === classId) return;
    const alreadyParent = relationshipsRef.current.some(relationship => (
      relationship.type === 'inheritance'
        && relationship.sourceId === classId
        && relationship.targetId === parentId
    ));
    if (alreadyParent) return;
    recordChange();
    setRelationships(previousRelationships => [...previousRelationships, {
      id: createUmlElementId(),
      sourceId: classId,
      targetId: parentId,
      type: 'inheritance',
    }]);
  }, [recordChange, setRelationships]);

  const removeInheritanceParent = useCallback((
    classId: string,
    parentId: string,
  ) => {
    const exists = relationshipsRef.current.some(relationship => (
      relationship.type === 'inheritance'
        && relationship.sourceId === classId
        && relationship.targetId === parentId
    ));
    if (!exists) return;
    recordChange();
    setRelationships(previousRelationships => previousRelationships.filter(
      relationship => !(
        relationship.type === 'inheritance'
          && relationship.sourceId === classId
          && relationship.targetId === parentId
      ),
    ));
  }, [recordChange, setRelationships]);

  const beginClassDrag = useCallback(() => {
    dragHistorySavedRef.current = false;
    dragGroupRef.current = null;
  }, []);

  /**
   * Dragging a selected class moves every selected class; dragging an
   * unselected class moves only that class.
   */
  const collectDragGroup = useCallback((classId: string) => {
    const selectedIds = getSelectedClassIds?.() ?? [];
    const movedIds = new Set(
      selectedIds.includes(classId) ? selectedIds : [classId],
    );
    const group = new Map<string, { x: number; y: number }>();
    for (const classItem of classesRef.current) {
      if (movedIds.has(classItem.id)) {
        group.set(classItem.id, { x: classItem.x, y: classItem.y });
      }
    }
    return group;
  }, [getSelectedClassIds]);

  const moveClass = useCallback((
    classId: string,
    x: number,
    y: number,
  ) => {
    if (!dragHistorySavedRef.current) {
      recordChange();
      dragHistorySavedRef.current = true;
    }
    dragGroupRef.current ??= collectDragGroup(classId);
    const group = dragGroupRef.current;
    const anchor = group.get(classId);
    const next = (!anchor || group.size <= 1)
      ? classesRef.current.map(classItem => (
        classItem.id === classId ? { ...classItem, x, y } : classItem
      ))
      : classesRef.current.map(classItem => {
        const start = group.get(classItem.id);
        return start
          ? { ...classItem, x: start.x + (x - anchor.x), y: start.y + (y - anchor.y) }
          : classItem;
      });
    classesRef.current = next;
    setClasses(next);
    onClassMoved?.(next, new Set(group.keys()));
  }, [collectDragGroup, onClassMoved, recordChange, setClasses]);

  const finishClassDrag = useCallback(() => {
    dragHistorySavedRef.current = false;
    dragGroupRef.current = null;
  }, []);

  const addRelationship = useCallback((
    sourceId: string,
    targetId: string,
  ): boolean => {
    if (sourceId === targetId) return false;
    const exists = relationshipsRef.current.some(relationship => (
      relationship.sourceId === sourceId
        && relationship.targetId === targetId
        && relationship.type === 'association'
    ));
    if (exists) return false;
    recordChange();
    const relationshipId = createUmlElementId();
    setRelationships(previousRelationships => [...previousRelationships, {
      id: relationshipId,
      sourceId,
      targetId,
      type: 'association',
      targetMultiplicity: '0..1',
      sourceMultiplicity: '1',
    }]);
    setSelectedRelationshipId(relationshipId);
    return true;
  }, [
    recordChange,
    setRelationships,
    setSelectedRelationshipId,
  ]);

  const deleteRelationship = useCallback((relationshipId: string) => {
    recordChange();
    setRelationships(previousRelationships => (
      keepDeleted
        ? previousRelationships.map(relationship => (
          relationship.id === relationshipId && relationship.type !== 'inheritance'
            ? { ...relationship, deleted: true }
            : relationship
        )).filter(relationship => !(relationship.id === relationshipId && relationship.type === 'inheritance'))
        : previousRelationships.filter(relationship => relationship.id !== relationshipId)
    ));
    setSelectedRelationshipId(previousId => (
      previousId === relationshipId ? null : previousId
    ));
  }, [keepDeleted, recordChange, setRelationships, setSelectedRelationshipId]);

  const updateRelationship = useCallback((
    relationshipId: string,
    patch: Partial<UMLRelationship>,
  ) => {
    recordChange();
    setRelationships(previousRelationships => previousRelationships.map(
      relationship => (
        relationship.id === relationshipId
          ? { ...relationship, ...patch }
          : relationship
      ),
    ));
  }, [recordChange, setRelationships]);

  return {
    edit,
    startNameEdit,
    startAttributeEdit,
    startOperationEdit,
    changeEdit,
    cancelEdit,
    flushPendingEdit,
    saveName,
    saveAttribute,
    saveOperation,
    addAttribute,
    deleteAttribute,
    addOperation,
    deleteOperation,
    addClass,
    deleteClass,
    deleteClasses,
    updateClass,
    getInheritanceParentIds,
    addInheritanceParent,
    removeInheritanceParent,
    beginClassDrag,
    moveClass,
    finishClassDrag,
    addRelationship,
    deleteRelationship,
    updateRelationship,
  };
}
