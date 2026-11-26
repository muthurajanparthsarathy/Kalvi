'use client';

import { ModulePeople } from '@/components/people/ModulePeople';

/** LMS → People: who LMS is on for through their role — students and staff are added here. */
export default function LmsPeoplePage() {
  return <ModulePeople module="lms" moduleName="LMS" tabs intro="Students and staff LMS is on for through their role. Anyone enrolled in a course also gets it, for their own courses." />;
}
