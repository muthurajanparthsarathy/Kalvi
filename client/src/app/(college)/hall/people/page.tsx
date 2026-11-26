'use client';

import { ModulePeople } from '@/components/people/ModulePeople';

/** Hall booking → People: everyone active in Hall booking, students and staff in one list. */
export default function HallPeoplePage() {
  return <ModulePeople module="hall" moduleName="Hall booking" intro="Everyone Hall booking is on for, whose role lets them do something here — book, approve, keep halls ready or manage them." />;
}
