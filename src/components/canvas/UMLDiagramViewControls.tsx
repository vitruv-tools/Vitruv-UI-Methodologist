import { UMLDiagramViewToolbar } from './UMLDiagramViewToolbar';
import { UMLDiagramFilterMenu } from './UMLDiagramFilterMenu';
import { UMLDiagramClassSearch } from './UMLDiagramClassSearch';
import type { UmlDiagramClass } from './umlDiagramTypes';
import type { UmlDiagramRelationshipLayout } from './umlDiagramLayoutGeometry';
import type { useUmlClassDetail } from '../../hooks/useUmlClassDetail';
import type { useUmlClassGroups } from '../../hooks/useUmlClassGroups';
import type { useUmlDiagramFocus } from '../../hooks/useUmlDiagramFocus';
import type { UseUmlFocusLayoutResult } from '../../hooks/useUmlFocusLayout';

export interface UMLDiagramViewControlsProps {
  classes: UmlDiagramClass[];
  selectedCount: number;
  arranging: boolean;
  onArrange: () => void;
  classDetail: ReturnType<typeof useUmlClassDetail>;
  groups: ReturnType<typeof useUmlClassGroups<UmlDiagramClass, UmlDiagramRelationshipLayout>>;
  focusView: ReturnType<typeof useUmlDiagramFocus<UmlDiagramClass, UmlDiagramRelationshipLayout>>;
  focusLayout: UseUmlFocusLayoutResult;
  onFocusSelection: () => void;
  onSearchSelect: (classId: string) => void;
}

/** View toolbar of the UML diagram: arrange, level of detail, grouping, filter, focus and search. */
export const UMLDiagramViewControls = ({
  classes,
  selectedCount,
  arranging,
  onArrange,
  classDetail,
  groups,
  focusView,
  focusLayout,
  onFocusSelection,
  onSearchSelect,
}: UMLDiagramViewControlsProps) => (
  <UMLDiagramViewToolbar
    arranging={arranging || focusLayout.arranging}
    onArrange={onArrange}
    suggestArrange={classDetail.boxSizesChanged || groups.groupingChanged}
    detailLevel={classDetail.detailLevel}
    onDetailLevelChange={classDetail.setDetailLevel}
    groupingMode={groups.groupingMode}
    onGroupingModeChange={groups.setGroupingMode}
    packagesAvailable={groups.packagesAvailable}
  >
    <UMLDiagramFilterMenu
      visibleTypes={focusView.visibleTypes}
      onToggleType={focusView.toggleRelationshipType}
      onShowOnlyType={focusView.showOnlyRelationshipType}
      onShowAllTypes={focusView.showAllRelationshipTypes}
      selectedCount={selectedCount}
      focusActive={Boolean(focusView.focus)}
      focusSummary={`${focusView.visibleClasses.length} of ${classes.length}`}
      focusHops={focusView.focusHops}
      onFocusHopsChange={focusView.setFocusHops}
      onFocusSelection={onFocusSelection}
      onExitFocus={focusView.exitFocus}
      ownFocusLayout={focusLayout.ownLayout}
      onOwnFocusLayoutChange={focusLayout.setOwnLayout}
    />
    <UMLDiagramClassSearch classes={classes} onSelectClass={onSearchSelect} />
  </UMLDiagramViewToolbar>
);
