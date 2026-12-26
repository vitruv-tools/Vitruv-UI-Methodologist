import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { findUmlClassesByName } from '../../utils/umlDiagramFocus';
import { UML } from './umlDiagramTheme';

export interface UMLDiagramClassSearchProps {
  classes: ReadonlyArray<{ id: string; name: string }>;
  /** Called with the chosen class; the diagram selects it and zooms to it. */
  onSelectClass: (classId: string) => void;
}

/** Find a class by name and bring it into view. */
export const UMLDiagramClassSearch = ({ classes, onSelectClass }: UMLDiagramClassSearchProps) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = useId();
  const matches = useMemo(() => findUmlClassesByName(classes, query), [classes, query]);
  const open = query.trim().length > 0;

  const choose = (classId: string) => {
    onSelectClass(classId);
    setQuery('');
    setActiveIndex(0);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Keep diagram shortcuts (delete, undo, copy) away from the search field.
    event.stopPropagation();
    if (event.key === 'Escape') {
      setQuery('');
      return;
    }
    if (matches.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex(previous => (previous + step + matches.length) % matches.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(matches[Math.min(activeIndex, matches.length - 1)].id);
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <input
        type="search"
        role="combobox"
        aria-label="Find class"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        placeholder="Find class…"
        value={query}
        onChange={event => {
          setQuery(event.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={handleKeyDown}
        style={{
          height: 34,
          width: 150,
          padding: '0 10px',
          border: `1px solid ${UML.border}`,
          borderRadius: 'var(--v-radius-control)',
          background: 'var(--v-chrome-hover)',
          color: UML.ink,
          fontSize: 12,
          fontFamily: UML.fontSans,
          boxSizing: 'border-box',
        }}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Matching classes"
          style={{
            position: 'absolute',
            top: 40,
            left: 0,
            minWidth: 200,
            maxHeight: 260,
            overflowY: 'auto',
            margin: 0,
            padding: 4,
            listStyle: 'none',
            borderRadius: 10,
            background: 'var(--v-chrome-bg)',
            border: `1px solid ${UML.border}`,
            boxShadow: '0 8px 24px rgba(15,23,42,0.16)',
            fontFamily: UML.fontSans,
            fontSize: 12,
          }}
        >
          {matches.length === 0 && (
            <li style={{ padding: '6px 8px', color: UML.textMuted }}>No matching class</li>
          )}
          {matches.map((match, index) => (
            <li
              key={match.id}
              role="option"
              aria-selected={index === activeIndex}
              onMouseDown={event => event.preventDefault()}
              onClick={() => choose(match.id)}
              // The input keeps the focus and handles the arrow keys; Enter on the option also picks it.
              onKeyDown={event => {
                if (event.key === 'Enter') choose(match.id);
              }}
              onMouseEnter={() => setActiveIndex(index)}
              style={{
                padding: '6px 8px',
                borderRadius: 6,
                cursor: 'pointer',
                color: UML.ink,
                background: index === activeIndex ? UML.primarySoft : 'transparent',
              }}
            >
              {match.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
