/**
 * One key per skill, however it's written: "JS", "javascript" and "Java Script" are all JavaScript; "Node", "NodeJS"
 * and "Node.js" are Node.js. Used to match students' skills (typed freely on their placement registration) to the
 * skills drives and job roles need (Settings → Dynamic fields → Skills).
 */
const ALIAS: Record<string, string> = {
  js: 'javascript',
  ecmascript: 'javascript',
  ts: 'typescript',
  golang: 'go',
  cpp: 'c++',
  cplusplus: 'c++',
  csharp: 'c#',
  dsa: 'datastructuresandalgorithms',
  datastructures: 'datastructuresandalgorithms',
  datastructuresalgorithms: 'datastructuresandalgorithms',
  algorithms: 'datastructuresandalgorithms',
  oops: 'oop',
  objectorientedprogramming: 'oop',
  reactjs: 'react',
  node: 'nodejs',
  dotnet: 'net',
  aspnet: 'net',
  rest: 'restapis',
  restapi: 'restapis',
  restfulapis: 'restapis',
  ml: 'machinelearning',
  dl: 'deeplearning',
  ai: 'artificialintelligence',
  msexcel: 'excel',
  microsoftexcel: 'excel',
  advancedexcel: 'excel',
  postgres: 'postgresql',
  mongo: 'mongodb',
  k8s: 'kubernetes',
  amazonwebservices: 'aws',
  html5: 'html',
  css3: 'css',
  communicationskills: 'communication',
  spring: 'springboot',
  angularjs: 'angular',
  vuejs: 'vue',
  dataanalytics: 'dataanalysis',
  manualtesting: 'testing',
  softwaretesting: 'testing',
  automationtesting: 'testing',
  networksecurity: 'cybersecurity',
  computernetworks: 'networking',
  networks: 'networking',
};

/** "Node.js" → "nodejs", "Data structures & algorithms" → "datastructuresandalgorithms", "JS" → "javascript". */
export function skillKey(name: string) {
  const k = name
    .trim()
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[\s._\-/()'",]+/g, '');
  return ALIAS[k] ?? k;
}

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []);
const items = (v: unknown) => (Array.isArray(v) ? (v as Array<Record<string, unknown>>).filter((x) => x && typeof x === 'object') : []);

/**
 * What a student's placement registration says they know: their skills (languages, tools, other, soft skills), their
 * projects' technologies, and the names of the courses and certifications they've done.
 */
export function studentSkillSources(profile: unknown) {
  const p = (profile ?? {}) as { professional?: Record<string, unknown>; certifications?: Record<string, unknown> };
  const sk = (p.professional?.skills ?? {}) as Record<string, unknown>;
  const c = p.certifications ?? {};
  return {
    skills: [...strings(sk.programmingLanguages), ...strings(sk.tools), ...strings(sk.otherSkills), ...strings(sk.softSkills)],
    projects: [...items(p.professional?.academicProjects), ...items(p.professional?.otherProjects)].flatMap((x) => strings(x.technologies)),
    certifications: [...items(c.online).map((x) => x.courseName), ...items(c.offline).map((x) => x.name), ...items(c.otherAssessments).map((x) => x.name)].filter(
      (x): x is string => typeof x === 'string' && !!x.trim(),
    ),
  };
}

/** Skills and project technologies a student lists (for counting how many students know each skill). */
export const studentSkillNames = (profile: unknown) => {
  const s = studentSkillSources(profile);
  return [...s.skills, ...s.projects];
};
