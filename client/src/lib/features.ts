/**
 * Switches for how Academic structure, Semesters and Regulations show.
 *
 * Academic structure comes first: the college sets up degrees, departments, batches and sections there, then adds
 * students (People picks all four from it) and courses (LMS, the same).
 *
 * ACADEMIC_PAGES — the three pages in the navigation and the command menu. On.
 * ACADEMIC_LINKS — other modules pointing at them (People's "From structure" / "See what they see", LMS's "Fill from
 * syllabus"). Off; set it to true to bring those links back.
 * NAMED_COURSE_PLACES — LMS also offering Dynamic fields' degrees and departments that Academic structure doesn't have
 * (Courses page, course form, Enrol). Off: Academic structure only; a course saved that way still shows, under
 * College-wide.
 */
export const ACADEMIC_PAGES = true;
export const ACADEMIC_LINKS = false;
export const NAMED_COURSE_PLACES = false;
