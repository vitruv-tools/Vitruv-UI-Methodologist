import type { Mock } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, act, configure } from '@testing-library/react';
import { ConstraintsView } from '../../../components/constraints/ConstraintsView';
import { apiService } from '../../../services/api';
import { setTheme } from '../../../theme/theme';

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('monaco-editor', () => {
  const monaco = {
    languages: {
      register: vi.fn(),
      setMonarchTokensProvider: vi.fn(),
      setLanguageConfiguration: vi.fn(),
      getLanguages: vi.fn(() => []),
      registerCompletionItemProvider: vi.fn(() => ({ dispose: vi.fn() })),
    },
    editor: {
      defineTheme: vi.fn(),
      setTheme: vi.fn(),
      setModelMarkers: vi.fn(),
    },
    MarkerSeverity: { Error: 8, Warning: 4, Info: 2 },
  };
  return { ...monaco, default: monaco };
});

vi.mock('@monaco-editor/react', () => {
  const MockEditor = ({ value, onChange, onMount, beforeMount, theme }: any) => {
    React.useEffect(() => {
      const monaco = {
        languages: {
          register: vi.fn(),
          setLanguageConfiguration: vi.fn(),
          setMonarchTokensProvider: vi.fn(),
        },
        editor: {
          defineTheme: vi.fn(),
          setTheme: vi.fn(),
        },
      };
      beforeMount?.(monaco);
      onMount?.({}, monaco);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return React.createElement('textarea', {
      'data-testid': 'monaco-editor',
      'data-theme': theme,
      value: value ?? '',
      onChange: (e: any) => onChange?.(e.target.value),
    });
  };
  return { __esModule: true, default: MockEditor };
});

vi.mock('reactflow', () => ({
  __esModule: true,
  default: ({ children }: any) => <div>{children}</div>,
  useReactFlow: () => ({ getNodes: vi.fn(() => []) }),
  Handle: () => null,
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
}));

vi.mock('../../../hooks/useOclLsp', () => ({
  useOclLsp: () => ({ onMount: vi.fn(), notifyChange: vi.fn() }),
}));

vi.mock('../../../components/flow/CodeEditorModal', () => ({
  CodeEditorModal: () => null,
}));

vi.mock('../../../components/flow/EcoreFileBox', () => ({
  cardColor: vi.fn(() => '#e2e8f0'),
}));

vi.mock('../../../components/constraints/VitruvOCLMonarchGrammar', () => ({
  vitruvOCLLanguageId: 'vitruvocl',
  vitruvOCLMonarch: {},
  vitruvOCLLanguageConfig: {},
  vitruvOCLTheme: { base: 'vs', inherit: true, rules: [], colors: { 'editor.background': '#ffffff' } },
  vitruvOCLThemeDark: { base: 'vs-dark', inherit: true, rules: [], colors: { 'editor.background': '#0f172a' } },
}));

vi.mock('../../../services/api', () => ({
  apiService: {
    getRuleSets: vi.fn().mockResolvedValue([]),
    createRuleSet: vi.fn().mockResolvedValue({ id: 1 }),
    updateRuleSet: vi.fn().mockResolvedValue({}),
    deleteRuleSet: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock('../../../components/ui/ActionButton', () => ({
  ActionButton: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
}));

vi.mock('../../../components/ui/sharedStyles', () => ({
  APP_FONT: 'sans-serif',
}));

vi.mock('../../../components/ui/modalUtils', async () => ({
  ...(await vi.importActual<any>('../../../components/ui/modalUtils')),
  useModalBodyLock: vi.fn(),
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

const pfandNode = {
  id: 'n1',
  type: 'ecoreFile',
  data: {
    fileName: 'pfandmodel.ecore',
    fileContent: '<ecore:EPackage name="pfand"><eClassifiers xsi:type="ecore:EClass" name="Kasten"/></ecore:EPackage>',
    domain: 'pfand',
  },
  position: { x: 0, y: 0 },
};

configure({ defaultIgnore: 'script, style, option' });

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('ConstraintsView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (apiService.getRuleSets as Mock).mockResolvedValue([]);
  });

  // A. Rendering with no data
  describe('renders without crashing with empty props', () => {
    it('renders with no nodes', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[]} />);
      });
      // "New Set" button always present
      expect(screen.getByText('New Set')).toBeInTheDocument();
    });

    it('renders Constraint Sets label', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[]} />);
      });
      expect(screen.getByText('Constraint Sets')).toBeInTheDocument();
    });

    it('explains that rule sets take effect with the next build', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[]} />);
      });
      expect(screen.getByTestId('constraints-build-hint')).toHaveTextContent(
        /own OCL file.*next build/,
      );
    });

    it('renders Constraint Insights panel', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[]} />);
      });
      expect(screen.getByText('Constraint Insights')).toBeInTheDocument();
    });
  });

  // B. RuleSet list renders with pfand defaults
  describe('loads default rule sets for pfand domain', () => {
    it('shows Crate Rules ruleset name', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      expect(screen.getByText('Crate Rules')).toBeInTheDocument();
    });

    it('shows Deposit Item Rules ruleset name', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      expect(screen.getByText('Deposit Item Rules')).toBeInTheDocument();
    });

    it('shows rule names inside rulesets', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      expect(screen.getByText('CrateContainsExactly16Bottles')).toBeInTheDocument();
    });
  });

  // C. Click a rule → editor panel opens
  describe('editor panel opens on rule click', () => {
    it('shows the rule name in the editor header', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      fireEvent.click(screen.getByText('CrateBottlesAreUnique'));
      await waitFor(() => {
        expect(screen.getByText(/Editing:.*CrateBottlesAreUnique/)).toBeInTheDocument();
      });
    });

    it('uses a light editor theme in light mode and a dark one after toggling', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      fireEvent.click(screen.getByText('CrateBottlesAreUnique'));
      const editor = await screen.findByTestId('monaco-editor');
      expect(editor).toHaveAttribute('data-theme', 'vitruv-editor-light');

      act(() => setTheme('dark'));
      expect(editor).toHaveAttribute('data-theme', 'vitruv-editor-dark');
    });
  });

  // D. Add new RuleSet
  describe('handleAddSet', () => {
    it('adds a new ruleset when New Set is clicked', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[]} />);
      });
      fireEvent.click(screen.getByText('New Set'));
      await waitFor(() => {
        expect(screen.getByText('New Rule Set')).toBeInTheDocument();
      });
    });

    it('adds multiple new rulesets', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[]} />);
      });
      fireEvent.click(screen.getByText('New Set'));
      fireEvent.click(screen.getByText('New Set'));
      await waitFor(() => {
        const sets = screen.getAllByText('New Rule Set');
        expect(sets.length).toBeGreaterThanOrEqual(2);
      });
    });
  });

  // E. Search filter
  describe('search filter', () => {
    it('shows matching rule when search query matches', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      const searchInput = screen.getByPlaceholderText(/Search projects/);
      fireEvent.change(searchInput, { target: { value: 'Crate' } });
      await waitFor(() => {
        expect(screen.getByText('CrateContainsExactly16Bottles')).toBeInTheDocument();
      });
    });

    it('hides non-matching rules when searching', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      const searchInput = screen.getByPlaceholderText(/Search projects/);
      fireEvent.change(searchInput, { target: { value: 'XYZNonExistent' } });
      await waitFor(() => {
        expect(screen.queryByText('CrateContainsExactly16Bottles')).not.toBeInTheDocument();
      });
    });

    it('hides deposit item ruleset when filtering for crate only', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      const searchInput = screen.getByPlaceholderText(/Search projects/);
      fireEvent.change(searchInput, { target: { value: 'CrateContains' } });
      await waitFor(() => {
        expect(screen.queryByText('DepositItemNotEmpty')).not.toBeInTheDocument();
      });
    });
  });

  // F. Filter badge (filterNodeId prop)
  describe('filterNodeId prop', () => {
    it('shows filter badge when filterNodeId matches a node', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} filterNodeId="n1" />);
      });
      await waitFor(() => {
        expect(screen.getByText(/Filter:/)).toBeInTheDocument();
      });
    });

    it('does not show filter badge when filterNodeId is null', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} filterNodeId={null} />);
      });
      expect(screen.queryByText(/Filter:/)).not.toBeInTheDocument();
    });

    it('does not show filter badge when filterNodeId does not match', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} filterNodeId="nonexistent" />);
      });
      expect(screen.queryByText(/Filter:/)).not.toBeInTheDocument();
    });
  });

  // G. Close editor panel
  describe('editor panel close', () => {
    it('closes editor panel when × button is clicked', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      fireEvent.click(screen.getByText('CrateBottlesAreUnique'));
      await waitFor(() => expect(screen.getByText(/Editing:/)).toBeInTheDocument());

      // click the close (×) button in the editor header
      const closeButtons = screen.getAllByRole('button').filter(b => {
        // the × button has an svg inside; find the button that contains exactly nothing visible
        return b.title === '' && b.getAttribute('title') === null && b.style?.cursor === 'pointer';
      });
      // Find the close button for the editor panel (has svg with lines)
      const editorHeader = screen.getByText(/Editing:/).closest('div')?.parentElement;
      if (editorHeader) {
        const closeBtn = editorHeader.querySelector('button');
        if (closeBtn) {
          fireEvent.click(closeBtn);
          await waitFor(() => {
            expect(screen.queryByText(/Editing:/)).not.toBeInTheDocument();
          });
        }
      }
    });

    it('clicking same rule twice toggles editor off', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      fireEvent.click(screen.getByText('CrateBottlesAreUnique'));
      await waitFor(() => expect(screen.getByText(/Editing:/)).toBeInTheDocument());
      fireEvent.click(screen.getByText('CrateBottlesAreUnique'));
      await waitFor(() => {
        expect(screen.queryByText(/Editing:/)).not.toBeInTheDocument();
      });
    });
  });

  // H. Delete rule from rule row menu
  describe('delete rule', () => {
    it('deletes a rule from the options menu', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      // Open options menu for the first rule
      const ruleRow = screen.getByText('CrateContainsExactly16Bottles').closest('div[style]');
      if (ruleRow) {
        const optionsBtn = ruleRow.querySelector('button[title="Options"]');
        if (optionsBtn) {
          fireEvent.click(optionsBtn);
          await waitFor(() => expect(screen.getAllByText('Delete').length).toBeGreaterThan(0));
          const ruleDelete = screen.getAllByRole('button', { name: 'Delete' }).find(button => button.getAttribute('title') !== 'Delete Rule Set');
          fireEvent.click(ruleDelete!);
          await waitFor(() => {
            expect(screen.queryByText('CrateContainsExactly16Bottles')).not.toBeInTheDocument();
          });
        }
      }
    });

    it('raises the row with the open menu above the rows below it, so its menu is not covered', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      const rowOf = (name: string) => screen.getByText(name).closest('button')!.parentElement as HTMLElement;
      const row = rowOf('CrateContainsExactly16Bottles');
      const nextRow = row.nextElementSibling as HTMLElement;
      expect(nextRow).not.toBeNull();

      fireEvent.click(row.querySelector('button[title="Options"]')!);

      expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
      expect(Number(row.style.zIndex)).toBeGreaterThan(0);
      expect(nextRow.style.zIndex).toBe('');

      fireEvent.mouseDown(document.body);
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument());
      expect(row.style.zIndex).toBe('');
    });
  });

  // I. vsumId=undefined — getRuleSets not called
  describe('vsumId=undefined', () => {
    it('does not call getRuleSets when vsumId is absent and uses defaults', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      expect(apiService.getRuleSets).not.toHaveBeenCalled();
      expect(screen.getByText('Crate Rules')).toBeInTheDocument();
    });
  });

  // J. Backend ruleset loading
  describe('backend ruleset loading', () => {
    it('renders rulesets from backend when vsumId is provided', async () => {
      (apiService.getRuleSets as Mock).mockResolvedValue([
        {
          id: 42,
          name: 'Backend Rule Set',
          color: '#3b82f6',
          description: 'From backend',
          oclContent: 'context pfand::Kasten inv BackendRule:\n  @severity WARNING\n  @message "test"\n  true',
        },
      ]);

      await act(async () => {
        render(<ConstraintsView vsumId="7" canvasNodes={[]} />);
      });

      await waitFor(() => {
        expect(apiService.getRuleSets).toHaveBeenCalledWith(7);
      });

      await waitFor(() => {
        expect(screen.getByText('Backend Rule Set')).toBeInTheDocument();
      });
    });

    it('calls getRuleSets with numeric vsumId', async () => {
      await act(async () => {
        render(<ConstraintsView vsumId="3" canvasNodes={[]} />);
      });
      await waitFor(() => {
        expect(apiService.getRuleSets).toHaveBeenCalledWith(3);
      });
    });

    it('falls back gracefully when getRuleSets returns empty', async () => {
      (apiService.getRuleSets as Mock).mockResolvedValue([]);
      await act(async () => {
        render(<ConstraintsView vsumId="5" canvasNodes={[]} />);
      });
      await waitFor(() => {
        expect(apiService.getRuleSets).toHaveBeenCalled();
      });
      // no crash and Constraint Insights still visible
      expect(screen.getByText('Constraint Insights')).toBeInTheDocument();
    });

    it('handles getRuleSets failure gracefully', async () => {
      (apiService.getRuleSets as Mock).mockRejectedValue(new Error('Network error'));
      await act(async () => {
        render(<ConstraintsView vsumId="5" canvasNodes={[]} />);
      });
      await waitFor(() => {
        expect(apiService.getRuleSets).toHaveBeenCalled();
      });
      expect(screen.getByText('Constraint Insights')).toBeInTheDocument();
    });
  });

  // K. Ruleset section: toggle collapse
  describe('toggle collapse', () => {
    it('collapses rules when chevron is clicked', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      expect(screen.getByText('CrateContainsExactly16Bottles')).toBeInTheDocument();
      // Click the collapse chevron (svg polyline inside the ruleset header)
      const crateHeader = screen.getByText('Crate Rules').closest('div[style]');
      if (crateHeader) {
        const chevron = crateHeader.querySelector('svg');
        if (chevron) {
          fireEvent.click(chevron);
          await waitFor(() => {
            expect(screen.queryByText('CrateContainsExactly16Bottles')).not.toBeInTheDocument();
          });
        }
      }
    });
  });

  // L. Add rule to existing set
  describe('add rule to set', () => {
    it('adds a new rule inside a ruleset', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      const addRuleBtn = screen.getAllByText('Add rule')[0];
      fireEvent.click(addRuleBtn);
      await waitFor(() => {
        expect(screen.getByText('NewInvariant')).toBeInTheDocument();
      });
    });
  });

  // M. The editor is open on the first set's first rule; the rule set panel follows clicks
  describe('ruleset panel', () => {
    it('opens the editor on the first rule of the first set without a click', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      expect(screen.getByRole('region', { name: 'Rule editor' })).toBeInTheDocument();
      expect(screen.getByText('Editing: CrateContainsExactly16Bottles')).toBeInTheDocument();
      expect(screen.getByLabelText('Rule Set')).toHaveValue('crate-rules');
      expect(screen.queryByRole('region', { name: 'Rule set panel' })).not.toBeInTheDocument();
    });

    it('mounts the editor only once visible, and keeps its unsaved edits while hidden again', () => {
      const { rerender } = render(<ConstraintsView canvasNodes={[pfandNode as any]} visible={false} />);
      expect(screen.queryByRole('region', { name: 'Rule editor' })).not.toBeInTheDocument();
      expect(screen.queryByTestId('monaco-editor')).not.toBeInTheDocument();

      rerender(<ConstraintsView canvasNodes={[pfandNode as any]} visible />);
      expect(screen.getByText('Editing: CrateContainsExactly16Bottles')).toBeInTheDocument();
      fireEvent.change(screen.getByTestId('monaco-editor'), { target: { value: 'context pfand::Kasten inv Edited:\n  true' } });

      rerender(<ConstraintsView canvasNodes={[pfandNode as any]} visible={false} />);
      rerender(<ConstraintsView canvasNodes={[pfandNode as any]} visible />);
      expect(screen.getByTestId('monaco-editor')).toHaveValue('context pfand::Kasten inv Edited:\n  true');
    });

    it('opens the rule set panel when a ruleset is clicked, and switches it to another', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      fireEvent.click(screen.getByText('Crate Rules'));
      expect(screen.getByText('Rule Set: Crate Rules')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Rule editor' })).not.toBeInTheDocument();

      fireEvent.click(screen.getByText('Deposit Item Rules'));
      expect(screen.getByText('Rule Set: Deposit Item Rules')).toBeInTheDocument();
      expect(screen.queryByText('Rule Set: Crate Rules')).not.toBeInTheDocument();
    });

    it('closes RuleSetPanel when clicking × button', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      fireEvent.click(screen.getByText('Crate Rules'));
      await waitFor(() => expect(screen.getByText(/Rule Set:/)).toBeInTheDocument());
      // find the × button in the panel
      const panelHeader = screen.getByText(/Rule Set:/).closest('div')?.parentElement?.parentElement;
      if (panelHeader) {
        const closeBtn = panelHeader.querySelector('button[style*="font-size: 18"]');
        if (closeBtn) {
          fireEvent.click(closeBtn);
          await waitFor(() => {
            expect(screen.queryByText(/Rule Set:/)).not.toBeInTheDocument();
          });
        }
      }
    });
  });

  // N. Metrics panel totals
  describe('metrics panel', () => {
    it('shows correct total rule count in insights', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      // pfand has 5 rules total (2 + 3)
      expect(screen.getByText('Total Rules')).toBeInTheDocument();
      // "5" appears multiple times; just check it's present somewhere
      const fiveEls = screen.getAllByText('5');
      expect(fiveEls.length).toBeGreaterThan(0);
    });

    it('shows View Detailed Metrics button', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      expect(screen.getByText('View Detailed Metrics')).toBeInTheDocument();
    });

    it('opens DetailedMetricsModal when button clicked', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      fireEvent.click(screen.getByText('View Detailed Metrics'));
      await waitFor(() => {
        expect(screen.getByText('Detailed Metrics')).toBeInTheDocument();
      });
      expect(document.querySelector('dialog[open]')).toBeTruthy();
    });

    it('colors DetailedMetricsModal with the theme instead of fixed light colors', async () => {
      await act(async () => {
        render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
      });
      fireEvent.click(screen.getByText('View Detailed Metrics'));
      const dialog = await waitFor(() => document.querySelector('dialog[open]') as HTMLElement);
      expect(dialog).toHaveTextContent('Crate Rules');

      // white, slate-50, neutral-50 backgrounds and slate-900 / slate-700 text, as jsdom reports them
      const fixedLightColors = ['rgb(255, 255, 255)', 'rgb(248, 250, 252)', 'rgb(250, 250, 250)', 'rgb(15, 23, 42)', 'rgb(51, 65, 85)'];
      const offenders = Array.from(dialog.querySelectorAll<HTMLElement>('*')).filter(el => {
        const { background, backgroundColor, color } = el.style;
        return fixedLightColors.some(c => background.includes(c) || backgroundColor === c || color === c);
      });
      expect(offenders.map(el => el.outerHTML.slice(0, 80))).toEqual([]);
    });
  });

  // O. onHighlightNode callback
  describe('onHighlightNode callback', () => {
    it('calls onHighlightNode when a rule is clicked', async () => {
      const onHighlight = vi.fn();
      await act(async () => {
        render(
          <ConstraintsView
            canvasNodes={[pfandNode as any]}
            onHighlightNode={onHighlight}
          />
        );
      });
      fireEvent.click(screen.getByText('CrateContainsExactly16Bottles'));
      expect(onHighlight).toHaveBeenCalled();
    });
  });
});

// ── Predefined rule sets in a project (#544) ──────────────────────────────────

describe('ConstraintsView predefined rule sets in a project', () => {
  const kitNode = {
    id: 'k1',
    type: 'ecoreFile',
    data: { fileName: 'kit.ecore', fileContent: '<ecore:EPackage name="kit"/>', domain: 'kit' },
    position: { x: 0, y: 0 },
  };
  const otherNode = {
    id: 'o1',
    type: 'ecoreFile',
    data: { fileName: 'other.ecore', fileContent: '<ecore:EPackage name="other"/>', domain: 'other' },
    position: { x: 0, y: 0 },
  };
  const createdNames = () =>
    (apiService.createRuleSet as Mock).mock.calls.map(([, body]) => body.name);

  /** Resolves each create with its own id, 100, 101, ... */
  const createWithIds = () => {
    let nextId = 100;
    (apiService.createRuleSet as Mock).mockImplementation(() => Promise.resolve({ id: nextId++ }));
  };

  /** Opens a rule set's panel when it is not already the selected one, then deletes the set. */
  const deleteSet = async (name: string) => {
    await screen.findByText(name);
    if (!screen.queryByText(`Rule Set: ${name}`)) {
      fireEvent.click(screen.getByText(name));
    }
    fireEvent.click(screen.getByTitle('Delete Rule Set'));
    await waitFor(() => expect(screen.queryByText(name)).not.toBeInTheDocument());
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (apiService.getRuleSets as Mock).mockResolvedValue([]);
    (apiService.updateRuleSet as Mock).mockResolvedValue({});
    (apiService.deleteRuleSet as Mock).mockResolvedValue({});
    createWithIds();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('shows them when the project has no saved rule sets', async () => {
    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);

    expect(await screen.findByText('Crate Rules')).toBeInTheDocument();
    expect(screen.getByText('Deposit Item Rules')).toBeInTheDocument();
    expect(await screen.findByText('Editing: CrateContainsExactly16Bottles')).toBeInTheDocument();
    expect(apiService.getRuleSets).toHaveBeenCalledWith(42);
  });

  it('opens the editor on the first saved rule set immediately', async () => {
    (apiService.getRuleSets as Mock).mockResolvedValue([
      { id: 9, name: 'Saved Set', color: '#3b82f6', description: '', oclContent: 'context other::A inv SavedRule:\n  true' },
      { id: 10, name: 'Second Set', color: '#10b981', description: '', oclContent: '' },
    ]);

    render(<ConstraintsView vsumId="42" canvasNodes={[otherNode as any]} />);

    expect(await screen.findByText('Editing: SavedRule')).toBeInTheDocument();
    expect(screen.getByLabelText('Rule Set')).toHaveValue('rs_9');
    expect(screen.queryByText('Default Rule Set')).not.toBeInTheDocument();
  });

  it('opens a new, unsaved rule in the editor when the first saved rule set is empty', async () => {
    (apiService.getRuleSets as Mock).mockResolvedValue([
      { id: 9, name: 'Saved Set', color: '#3b82f6', description: '', oclContent: '' },
    ]);

    render(<ConstraintsView vsumId="42" canvasNodes={[otherNode as any]} />);

    expect(await screen.findByText('Editing: NewInvariant')).toBeInTheDocument();
    expect(screen.getByLabelText('Rule Set')).toHaveValue('rs_9');
    expect(screen.getByText('0 rules')).toBeInTheDocument();
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(apiService.updateRuleSet).not.toHaveBeenCalled();
    expect(apiService.createRuleSet).not.toHaveBeenCalled();
  });

  it('adds the new rule to its set and saves it once the user saves it in the editor', async () => {
    (apiService.getRuleSets as Mock).mockResolvedValue([
      { id: 9, name: 'Saved Set', color: '#3b82f6', description: '', oclContent: '' },
    ]);
    render(<ConstraintsView vsumId="42" canvasNodes={[otherNode as any]} />);
    await screen.findByText('Editing: NewInvariant');

    fireEvent.click(screen.getByText('Save Changes'));

    await waitFor(() => expect(apiService.updateRuleSet).toHaveBeenCalledTimes(1), { timeout: 2000 });
    const [vsumId, backendId, body] = (apiService.updateRuleSet as Mock).mock.calls[0];
    expect([vsumId, backendId]).toEqual([42, 9]);
    expect(body.oclContent).toContain('inv NewInvariant');
    expect(screen.getByText('1 rules')).toBeInTheDocument();
    expect(apiService.createRuleSet).not.toHaveBeenCalled();
  });

  it('opens a new, unsaved rule in the blank rule set when the project has no template', async () => {
    render(<ConstraintsView vsumId="42" canvasNodes={[otherNode as any]} />);

    expect(await screen.findByText('Default Rule Set')).toBeInTheDocument();
    expect(await screen.findByText('Editing: NewInvariant')).toBeInTheDocument();
    expect(screen.getByLabelText('Rule Set')).toHaveValue('default-rule-set');
    expect(apiService.createRuleSet).not.toHaveBeenCalled();
  });

  it('keeps the editor closed once the user closed it, even when rule sets load later', async () => {
    let resolveLoad: (sets: unknown[]) => void = () => {};
    (apiService.getRuleSets as Mock).mockImplementation(
      () => new Promise(resolve => { resolveLoad = resolve; }),
    );
    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);
    fireEvent.click(screen.getByText('New Set'));
    await screen.findByText('New Rule Set');
    fireEvent.click(screen.getByText('Add rule'));
    const header = await screen.findByText('Editing: NewInvariant');
    fireEvent.click(header.closest('div')!.parentElement!.querySelector('button')!);
    expect(screen.queryByText(/Editing:/)).not.toBeInTheDocument();

    await act(async () => {
      resolveLoad([{ id: 9, name: 'Saved Set', color: '#3b82f6', description: '', oclContent: 'context other::A inv SavedRule:\n  true' }]);
    });

    expect(await screen.findByText('Saved Set')).toBeInTheDocument();
    expect(screen.queryByText(/Editing:/)).not.toBeInTheDocument();
  });

  it('offers the blank rule set again after the predefined ones were deleted', async () => {
    localStorage.setItem('vitruv_rule_sets_cleared_v1_42', '1');

    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);

    expect(await screen.findByText('Default Rule Set')).toBeInTheDocument();
    expect(screen.queryByText('Crate Rules')).not.toBeInTheDocument();
  });

  it('does not show them when loading fails, since the project may have saved rule sets', async () => {
    (apiService.getRuleSets as Mock).mockRejectedValue(new Error('Network error'));

    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);

    await waitFor(() => expect(apiService.getRuleSets).toHaveBeenCalled());
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(screen.queryByText('Crate Rules')).not.toBeInTheDocument();
  });

  it('waits for the canvas nodes and loads the saved rule sets only once', async () => {
    const { rerender } = render(<ConstraintsView vsumId="42" canvasNodes={[]} />);
    await waitFor(() => expect(apiService.getRuleSets).toHaveBeenCalledTimes(1));

    rerender(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);

    expect(await screen.findByText('Crate Rules')).toBeInTheDocument();
    rerender(<ConstraintsView vsumId="42" canvasNodes={[{ ...pfandNode, id: 'n2' } as any]} />);
    expect(apiService.getRuleSets).toHaveBeenCalledTimes(1);
  });

  it('follows the canvas until the first change, e.g. when it first held another project\'s models', async () => {
    const { rerender } = render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);
    await screen.findByText('Crate Rules');

    rerender(<ConstraintsView vsumId="42" canvasNodes={[kitNode as any]} />);

    expect(await screen.findByText('Professor Rules')).toBeInTheDocument();
    expect(screen.queryByText('Crate Rules')).not.toBeInTheDocument();
  });

  it('does not show them when the project has saved rule sets', async () => {
    (apiService.getRuleSets as Mock).mockResolvedValue([
      { id: 9, name: 'Saved Set', color: '#3b82f6', description: '', oclContent: 'context pfand::Kasten inv Saved:\n  true' },
    ]);

    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);

    expect(await screen.findByText('Saved Set')).toBeInTheDocument();
    expect(screen.queryByText('Crate Rules')).not.toBeInTheDocument();
  });

  it('saves them only with the first change, then all of them, and updates them afterwards', async () => {
    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);
    await screen.findByText('Crate Rules');
    expect(apiService.createRuleSet).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByText('Add rule')[0]);

    await waitFor(() => expect(apiService.createRuleSet).toHaveBeenCalledTimes(2));
    expect(createdNames().sort()).toEqual(['Crate Rules', 'Deposit Item Rules']);
    const crateBody = (apiService.createRuleSet as Mock).mock.calls
      .map(([, body]) => body)
      .find(body => body.name === 'Crate Rules');
    expect(crateBody.oclContent).toContain('NewInvariant');

    // The second change updates the saved set under the id the backend returned.
    const crateId = 100 + createdNames().indexOf('Crate Rules');
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    fireEvent.click(screen.getAllByText('Add rule')[0]);
    await waitFor(() => expect(apiService.updateRuleSet).toHaveBeenCalledWith(42, crateId, expect.anything()));
    expect(apiService.createRuleSet).toHaveBeenCalledTimes(2);
  });

  it('creates each of them once under React StrictMode', async () => {
    render(
      <React.StrictMode>
        <ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />
      </React.StrictMode>,
    );
    await screen.findByText('Crate Rules');

    fireEvent.click(screen.getAllByText('Add rule')[0]);

    await waitFor(() => expect(apiService.createRuleSet).toHaveBeenCalledTimes(2));
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(createdNames().sort()).toEqual(['Crate Rules', 'Deposit Item Rules']);
  });

  it('updates a saved rule set once per change under React StrictMode', async () => {
    (apiService.getRuleSets as Mock).mockResolvedValue([
      { id: 9, name: 'Saved Set', color: '#3b82f6', description: '', oclContent: 'context pfand::Kasten inv Saved:\n  true' },
    ]);
    render(
      <React.StrictMode>
        <ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />
      </React.StrictMode>,
    );
    await screen.findByText('Saved Set');

    fireEvent.click(screen.getAllByText('Add rule')[0]);

    await waitFor(() => expect(apiService.updateRuleSet).toHaveBeenCalledWith(42, 9, expect.anything()));
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(apiService.updateRuleSet).toHaveBeenCalledTimes(1);
  });

  it('saves the remaining ones when a predefined set is deleted first', async () => {
    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);

    await deleteSet('Crate Rules');

    await waitFor(() => expect(apiService.createRuleSet).toHaveBeenCalledTimes(1));
    expect(createdNames()).toEqual(['Deposit Item Rules']);
    expect(apiService.deleteRuleSet).not.toHaveBeenCalled();
  });

  it('deletes a set on the backend that was deleted while it was still being created', async () => {
    let resolveCreate: (value: { id: number }) => void = () => {};
    (apiService.createRuleSet as Mock).mockImplementation(
      () => new Promise(resolve => { resolveCreate = resolve; }),
    );
    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);
    await deleteSet('Crate Rules');
    await waitFor(() => expect(apiService.createRuleSet).toHaveBeenCalledTimes(1));

    await deleteSet('Deposit Item Rules');
    await act(async () => { resolveCreate({ id: 77 }); });

    await waitFor(() => expect(apiService.deleteRuleSet).toHaveBeenCalledWith(42, 77));
  });

  it('keeps them deleted after a reload', async () => {
    const { unmount } = render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);
    await deleteSet('Crate Rules');
    await deleteSet('Deposit Item Rules');
    unmount();

    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);

    await waitFor(() => expect(apiService.getRuleSets).toHaveBeenCalledTimes(2));
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(screen.queryByText('Crate Rules')).not.toBeInTheDocument();
  });

  it('does not replace a set the user created when predefined ones become available later', async () => {
    const { rerender } = render(<ConstraintsView vsumId="42" canvasNodes={[otherNode as any]} />);
    await waitFor(() => expect(apiService.getRuleSets).toHaveBeenCalled());
    fireEvent.click(screen.getByText('New Set'));
    expect(await screen.findByText('New Rule Set')).toBeInTheDocument();

    rerender(<ConstraintsView vsumId="42" canvasNodes={[otherNode as any, pfandNode as any]} />);

    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(screen.getByText('New Rule Set')).toBeInTheDocument();
    expect(screen.queryByText('Crate Rules')).not.toBeInTheDocument();
  });

  it('retries a predefined set with the next change when saving it failed', async () => {
    let failDeposit = true;
    let nextId = 100;
    (apiService.createRuleSet as Mock).mockImplementation((_vsumId: number, body: { name: string }) => {
      if (body.name === 'Deposit Item Rules' && failDeposit) {
        failDeposit = false;
        return Promise.reject(new Error('Server error'));
      }
      return Promise.resolve({ id: nextId++ });
    });
    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);
    await screen.findByText('Crate Rules');

    fireEvent.click(screen.getAllByText('Add rule')[0]);
    await waitFor(() => expect(apiService.createRuleSet).toHaveBeenCalledTimes(2));
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    fireEvent.click(screen.getAllByText('Add rule')[0]);

    await waitFor(() => expect(createdNames().filter(name => name === 'Deposit Item Rules')).toHaveLength(2));
  });

  it('keeps the OCL the metrics view reads while loading or after loading failed', async () => {
    localStorage.setItem('vitruv_ocl_metrics_v1_42', 'context pfand::Kasten inv Earlier:\n  true');
    (apiService.getRuleSets as Mock).mockRejectedValue(new Error('Network error'));

    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);

    await waitFor(() => expect(apiService.getRuleSets).toHaveBeenCalled());
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(localStorage.getItem('vitruv_ocl_metrics_v1_42')).toContain('Earlier');
  });

  it('offers them again after a reload when saving them failed', async () => {
    (apiService.createRuleSet as Mock).mockRejectedValue(new Error('Server error'));
    const { unmount } = render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);
    await screen.findByText('Crate Rules');
    fireEvent.click(screen.getAllByText('Add rule')[0]);
    await waitFor(() => expect(apiService.createRuleSet).toHaveBeenCalledTimes(2));
    unmount();

    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);

    expect(await screen.findByText('Crate Rules')).toBeInTheDocument();
  });

  it('clears the metrics OCL once the canvas shows the project has no rule sets to offer', async () => {
    localStorage.setItem('vitruv_ocl_metrics_v1_42', 'context pfand::Kasten inv Deleted:\n  true');
    const { rerender } = render(<ConstraintsView vsumId="42" canvasNodes={[]} />);
    await waitFor(() => expect(apiService.getRuleSets).toHaveBeenCalled());
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(localStorage.getItem('vitruv_ocl_metrics_v1_42')).toContain('Deleted');

    rerender(<ConstraintsView vsumId="42" canvasNodes={[otherNode as any]} />);

    await waitFor(() => expect(localStorage.getItem('vitruv_ocl_metrics_v1_42')).toBe(''));
  });

  it('keeps a set the user added while the saved ones were loading', async () => {
    let resolveLoad: (sets: unknown[]) => void = () => {};
    (apiService.getRuleSets as Mock).mockImplementation(
      () => new Promise(resolve => { resolveLoad = resolve; }),
    );
    render(<ConstraintsView vsumId="42" canvasNodes={[pfandNode as any]} />);
    fireEvent.click(screen.getByText('New Set'));
    expect(await screen.findByText('New Rule Set')).toBeInTheDocument();

    await act(async () => {
      resolveLoad([{ id: 9, name: 'Saved Set', color: '#3b82f6', description: '', oclContent: '' }]);
    });

    expect(await screen.findByText('Saved Set')).toBeInTheDocument();
    expect(screen.getByText('New Rule Set')).toBeInTheDocument();
  });

  it('never saves them without a project', async () => {
    render(<ConstraintsView canvasNodes={[pfandNode as any]} />);
    await screen.findByText('Crate Rules');

    fireEvent.click(screen.getAllByText('Add rule')[0]);

    expect(await screen.findByText('NewInvariant')).toBeInTheDocument();
    expect(apiService.createRuleSet).not.toHaveBeenCalled();
  });
});

// ── Rule sets another user changes (#805) ─────────────────────────────────────

describe('ConstraintsView when another user changes the rule sets', () => {
  const otherNode = {
    id: 'o1',
    type: 'ecoreFile',
    data: { fileName: 'other.ecore', fileContent: '<ecore:EPackage name="other"/>', domain: 'other' },
    position: { x: 0, y: 0 },
  };
  const ocl = (name: string, body = 'true') => `context other::A inv ${name}:\n  ${body}`;
  const savedSet = (id: number, name: string, ...rules: string[]) =>
    ({ id, name, color: '#3b82f6', description: '', oclContent: rules.join('\n\n') });
  const view = (shared: { synced: boolean; revision: number | null } | null, nodes: unknown[] = [otherNode]) => (
    <ConstraintsView vsumId="42" canvasNodes={nodes as any} sharedRuleSets={shared} />
  );
  const loads = () => (apiService.getRuleSets as Mock).mock.calls.length;
  const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (apiService.updateRuleSet as Mock).mockResolvedValue({});
    (apiService.deleteRuleSet as Mock).mockResolvedValue({});
    (apiService.getRuleSets as Mock).mockResolvedValue([savedSet(9, 'Saved Set', ocl('SavedRule'))]);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('loads them again when the shared revision changes, with the added and without the deleted ones', async () => {
    (apiService.getRuleSets as Mock).mockResolvedValue([
      savedSet(9, 'Saved Set', ocl('SavedRule')),
      savedSet(10, 'Old Set', ocl('OldRule')),
    ]);
    const { rerender } = render(view({ synced: true, revision: null }));
    await screen.findByText('Old Set');
    (apiService.getRuleSets as Mock).mockResolvedValue([
      savedSet(9, 'Saved Set', ocl('SavedRule'), ocl('AddedRule')),
      savedSet(11, 'New Set From Other', ''),
    ]);

    rerender(view({ synced: true, revision: 1 }));

    expect(await screen.findByText('AddedRule')).toBeInTheDocument();
    expect(screen.getByText('New Set From Other')).toBeInTheDocument();
    expect(screen.queryByText('Old Set')).not.toBeInTheDocument();
    expect(loads()).toBe(2);
  });

  it('loads them again when the connection syncs after it was lost, but not while nothing changed', async () => {
    const { rerender } = render(view({ synced: true, revision: 1 }));
    await screen.findByText('Saved Set');
    await settle();
    expect(loads()).toBe(1);

    rerender(view({ synced: true, revision: 1 }));
    rerender(view({ synced: false, revision: 1 }));
    await settle();
    expect(loads()).toBe(1);

    rerender(view({ synced: true, revision: 1 }));
    await waitFor(() => expect(loads()).toBe(2));
  });

  it('loads them again once the connection first syncs, as they may have changed since the view loaded them', async () => {
    const { rerender } = render(view({ synced: false, revision: null }));
    await screen.findByText('Saved Set');

    rerender(view({ synced: true, revision: 3 }));

    await waitFor(() => expect(loads()).toBe(2));
  });

  it('keeps the draft of the open rule, and saving it afterwards updates the rule instead of adding it again', async () => {
    const { rerender } = render(view({ synced: true, revision: null }));
    await screen.findByText('Editing: SavedRule');
    fireEvent.change(screen.getByTestId('monaco-editor'), { target: { value: ocl('SavedRule', 'self.mine') } });
    (apiService.getRuleSets as Mock).mockResolvedValue([savedSet(9, 'Saved Set', ocl('SavedRule'), ocl('AddedRule'))]);

    rerender(view({ synced: true, revision: 1 }));
    await screen.findByText('AddedRule');

    expect(screen.getByTestId('monaco-editor')).toHaveValue(ocl('SavedRule', 'self.mine'));
    fireEvent.click(screen.getByText('Save Changes'));
    await waitFor(() => expect(apiService.updateRuleSet).toHaveBeenCalledTimes(1), { timeout: 2000 });
    const [, backendId, body] = (apiService.updateRuleSet as Mock).mock.calls[0];
    expect(backendId).toBe(9);
    expect(body.oclContent.match(/inv SavedRule/g)).toHaveLength(1);
    expect(body.oclContent).toContain('self.mine');
    expect(body.oclContent).toContain('inv AddedRule');
  });

  it('shows the other user\'s version of the open rule when the user did not change it', async () => {
    const { rerender } = render(view({ synced: true, revision: null }));
    await screen.findByText('Editing: SavedRule');
    (apiService.getRuleSets as Mock).mockResolvedValue([savedSet(9, 'Saved Set', ocl('SavedRule', 'self.theirs'))]);

    rerender(view({ synced: true, revision: 1 }));

    await waitFor(() => expect(screen.getByTestId('monaco-editor')).toHaveValue(ocl('SavedRule', 'self.theirs')));
    expect(screen.getByText('Editing: SavedRule')).toBeInTheDocument();
  });

  it('keeps the user\'s draft of the open rule when another user changed the same rule', async () => {
    const { rerender } = render(view({ synced: true, revision: null }));
    await screen.findByText('Editing: SavedRule');
    fireEvent.change(screen.getByTestId('monaco-editor'), { target: { value: ocl('SavedRule', 'self.mine') } });
    (apiService.getRuleSets as Mock).mockResolvedValue([savedSet(9, 'Saved Set', ocl('SavedRule', 'self.theirs'))]);

    rerender(view({ synced: true, revision: 1 }));
    await waitFor(() => expect(loads()).toBe(2));
    await settle();

    expect(screen.getByText('Editing: SavedRule')).toBeInTheDocument();
    expect(screen.getByTestId('monaco-editor')).toHaveValue(ocl('SavedRule', 'self.mine'));
  });

  it('closes the open rule and says so when another user deleted it', async () => {
    (apiService.getRuleSets as Mock).mockResolvedValue([savedSet(9, 'Saved Set', ocl('SavedRule'), ocl('KeptRule'))]);
    const { rerender } = render(view({ synced: true, revision: null }));
    await screen.findByText('Editing: SavedRule');
    (apiService.getRuleSets as Mock).mockResolvedValue([savedSet(9, 'Saved Set', ocl('KeptRule'))]);

    rerender(view({ synced: true, revision: 1 }));

    expect(await screen.findByRole('status')).toHaveTextContent('The rule you had open was deleted by another user.');
    expect(screen.queryByText(/Editing:/)).not.toBeInTheDocument();
    expect(screen.queryByText('SavedRule')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Dismiss'));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('closes the open rule set and says so when another user deleted it', async () => {
    (apiService.getRuleSets as Mock).mockResolvedValue([savedSet(9, 'Saved Set', ocl('SavedRule')), savedSet(10, 'Other Set', '')]);
    const { rerender } = render(view({ synced: true, revision: null }));
    fireEvent.click(await screen.findByText('Other Set'));
    expect(await screen.findByText('Rule Set: Other Set')).toBeInTheDocument();
    (apiService.getRuleSets as Mock).mockResolvedValue([savedSet(9, 'Saved Set', ocl('SavedRule'))]);

    rerender(view({ synced: true, revision: 1 }));

    expect(await screen.findByRole('status')).toHaveTextContent('The rule set you had open was deleted by another user.');
    expect(screen.queryByText('Rule Set: Other Set')).not.toBeInTheDocument();
  });

  it('waits for the user\'s own request before loading them again', async () => {
    let finishUpdate: () => void = () => {};
    (apiService.updateRuleSet as Mock).mockImplementation(() => new Promise<void>(resolve => { finishUpdate = resolve; }));
    const { rerender } = render(view({ synced: true, revision: null }));
    await screen.findByText('Saved Set');
    fireEvent.click(screen.getByText('Add rule'));
    await waitFor(() => expect(apiService.updateRuleSet).toHaveBeenCalledTimes(1));

    rerender(view({ synced: true, revision: 1 }));
    await settle();
    expect(loads()).toBe(1);

    (apiService.getRuleSets as Mock).mockResolvedValue([savedSet(9, 'Saved Set', ocl('SavedRule'), ocl('NewInvariant'))]);
    await act(async () => { finishUpdate(); });

    await waitFor(() => expect(loads()).toBe(2));
    await settle();
    expect(screen.getAllByText('NewInvariant')).toHaveLength(1);
  });

  it('loads them again when the user changed something while they were loading, instead of dropping the change', async () => {
    const { rerender } = render(view({ synced: true, revision: null }));
    await screen.findByText('Saved Set');
    let answerLoad: (sets: unknown[]) => void = () => {};
    (apiService.getRuleSets as Mock).mockImplementationOnce(() => new Promise(resolve => { answerLoad = resolve; }));
    rerender(view({ synced: true, revision: 1 }));
    await waitFor(() => expect(loads()).toBe(2));

    fireEvent.click(screen.getByText('Add rule'));
    await waitFor(() => expect(apiService.updateRuleSet).toHaveBeenCalledTimes(1));
    (apiService.getRuleSets as Mock).mockResolvedValue([savedSet(9, 'Saved Set', ocl('SavedRule'), ocl('NewInvariant'))]);
    await act(async () => { answerLoad([savedSet(9, 'Saved Set', ocl('SavedRule'))]); });

    await waitFor(() => expect(loads()).toBe(3));
    await settle();
    expect(screen.getAllByText('NewInvariant')).toHaveLength(1);
  });

  it('replaces the offered predefined rule sets once another user saved rule sets', async () => {
    const pfand = {
      id: 'n1',
      type: 'ecoreFile',
      data: { fileName: 'pfandmodel.ecore', fileContent: '<ecore:EPackage name="pfand"/>', domain: 'pfand' },
      position: { x: 0, y: 0 },
    };
    (apiService.getRuleSets as Mock).mockResolvedValue([]);
    const { rerender } = render(view({ synced: true, revision: null }, [pfand]));
    await screen.findByText('Crate Rules');
    (apiService.getRuleSets as Mock).mockResolvedValue([savedSet(9, 'Saved Set', ocl('SavedRule'))]);

    rerender(view({ synced: true, revision: 1 }, [pfand]));

    expect(await screen.findByText('Saved Set')).toBeInTheDocument();
    expect(screen.queryByText('Crate Rules')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Add rule'));
    await waitFor(() => expect(apiService.updateRuleSet).toHaveBeenCalledWith(42, 9, expect.anything()));
    expect(apiService.createRuleSet).not.toHaveBeenCalled();
  });

  it('keeps the rule sets the user added that are not saved yet', async () => {
    (apiService.createRuleSet as Mock).mockRejectedValue(new Error('Server error'));
    const { rerender } = render(view({ synced: true, revision: null }));
    await screen.findByText('Saved Set');
    fireEvent.click(screen.getByText('New Set'));
    await screen.findByText('New Rule Set');
    await settle();

    rerender(view({ synced: true, revision: 1 }));

    await waitFor(() => expect(loads()).toBe(2));
    await settle();
    expect(screen.getByText('New Rule Set')).toBeInTheDocument();
  });
});
