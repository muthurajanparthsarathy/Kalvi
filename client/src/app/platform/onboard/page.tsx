import { redirect } from 'next/navigation';

/** The onboarding list now lives in Colleges › Onboarding; the wizard stays under /platform/onboard/new and /platform/onboard/[id]. */
export default function OnboardingPage() {
  redirect('/platform/colleges?view=onboarding');
}
