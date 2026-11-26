'use client';

import { ModulePeople } from '@/components/people/ModulePeople';

/** Placement → People: the season's students and the staff active in Placement, on their own tabs. */
export default function PlacementPeoplePage() {
  return <ModulePeople module="placement" moduleName="Placement" tabs intro="Students in the current placement season, and the staff who work in Placement — officers, coordinators, HODs and reviewers." />;
}
