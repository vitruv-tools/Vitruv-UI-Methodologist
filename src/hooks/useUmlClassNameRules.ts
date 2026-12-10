import { useCallback, useMemo, type Dispatch, type SetStateAction } from 'react';
import { collectNonClassClassifierNames } from '../utils/ecoreDocument';
import { SAVE_MESSAGE_DURATION_MS } from '../components/canvas/umlDiagramCanvasHelpers';

/**
 * Class names must stay unique: among the classes, and against the enums and data types of the
 * file, which the diagram does not show. Saving relies on it to find each class in the file.
 */
export function useUmlClassNameRules(
  ecoreContent: string,
  setMessage: Dispatch<SetStateAction<string>>,
): { reservedClassNames: string[]; onClassNameRejected: (name: string) => void } {
  const reservedClassNames = useMemo(
    () => collectNonClassClassifierNames(ecoreContent),
    [ecoreContent],
  );
  const onClassNameRejected = useCallback((name: string) => {
    setMessage(`"${name}" is already the name of another class or type`);
    setTimeout(() => setMessage(''), SAVE_MESSAGE_DURATION_MS);
  }, [setMessage]);
  return { reservedClassNames, onClassNameRejected };
}
