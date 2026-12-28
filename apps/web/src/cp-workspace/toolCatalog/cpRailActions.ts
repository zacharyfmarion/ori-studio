/**
 * Which crease-pattern tools the rail offers, in which groups.
 *
 * One list, read by both surfaces that draw it — the rail's icon grid and the
 * touch picker's labelled sheet. The picker exists to *name* what the rail
 * shows, so a picker that computed its own filter could quietly stop naming
 * some of it.
 */
import {
  ORISTUDIO_CP_ACTION_GROUPS,
  cpActionsForGroup,
  type OristudioCpActionDefinition,
  type OristudioCpActionGroupDefinition,
  type OristudioCpActionId,
} from '../../lib/oristudioCpActions';

export interface CpRailGroup {
  group: OristudioCpActionGroupDefinition;
  actions: readonly OristudioCpActionDefinition[];
}

/** True for a tool that earns a place on the rail. */
export function isCpRailAction(action: OristudioCpActionDefinition): boolean {
  return action.placement === 'left-rail' || action.placement === 'left-rail-overflow';
}

/** Which tools a screen has, for one that does not have them all. */
export type CpToolFilter = (id: OristudioCpActionId) => boolean;

/** Every rail group that has at least one tool, in catalogue order. */
export function cpRailGroups(offers?: CpToolFilter): readonly CpRailGroup[] {
  return ORISTUDIO_CP_ACTION_GROUPS.map((group) => ({
    group,
    actions: cpActionsForGroup(group.id).filter(
      (action) => isCpRailAction(action) && (!offers || offers(action.id))
    ),
  })).filter((entry) => entry.actions.length > 0);
}
