import { randomUniqueSuffix } from './secureRandom';

/** Id for a UML class, member, or relationship. It never changes when the element is renamed. */
export function createUmlElementId(): string {
  return randomUniqueSuffix();
}
